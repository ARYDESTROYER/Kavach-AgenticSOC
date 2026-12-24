/**
 * Build-artifact regression test — keeps heavy vendor libraries OUT of the
 * first-paint (entry) graph.
 *
 * Two perf-bundle findings this locks:
 *   1. recharts (422 KB / 112 KB gzip) was eagerly loaded on first paint because a
 *      manualChunks co-location bug pulled clsx into the recharts chunk, so the
 *      entry's cn() statically imported recharts. Fix: split clsx/tailwind-merge
 *      into their own `utils` chunk BEFORE the recharts branch in vite.config.ts.
 *   2. framer-motion (111 KB / 37 KB gzip) loaded on first paint via the eager
 *      Login -> loginParts -> framer-motion chain. Fix: the login hero animation is
 *      now pure CSS, so framer-motion is gone from the bundle entirely.
 *   3. motion.dev (the framer-motion successor, npm `motion`) was RE-ADDED behind a
 *      single lazy boundary (soc/components/motion/*): the provider + `m` re-export are
 *      reached ONLY through lazy page chunks (CaseDetail/Cases, each wrapping itself in
 *      MotionProvider) + AppShell's DYNAMIC import() of RouteMotion. So a `motion-*.js`
 *      chunk now EXISTS but must stay lazy — never modulepreloaded, never statically
 *      imported by the entry, and never imported by the eager App/Login/Wizard/AppShell/
 *      NavSidebar chain (mirrors the recharts lazy-chunk pattern).
 *
 * The assertions read the PRODUCED bundle (the static `dist/` output IS the check —
 * there is no browser/Playwright dependency). They run against an already-built
 * `dist/` (the CI / integrator flow is `vite build` then the test suite). When no
 * build is present these build-artifact cases SKIP with a clear hint rather than
 * fail — a programmatic build cannot run inside the jsdom test environment because
 * esbuild requires a real Node env. The source-level guards below need no build and
 * always run.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';

import { CATEGORY_MARK_CATALOG } from '@/design-system/assets/category-marks';
import { SOURCE_MARK_CATALOG } from '@/design-system/assets/source-marks';

const HERE = path.dirname(fileURLToPath(import.meta.url));
// .../webui/src/soc/__tests__ -> .../webui
const WEBUI_ROOT = path.resolve(HERE, '..', '..', '..');
const DIST = path.join(WEBUI_ROOT, 'dist');
const HAS_DIST = fs.existsSync(path.join(DIST, 'index.html'));
// The CI production-build lane runs this file after `npm run build` with
// REQUIRE_DIST_BUILD=1, so the build-artifact cases below run there and can never pass by
// skipping; the test lane (no build) still skips them and keeps the source guards.
const REQUIRE_DIST = process.env.REQUIRE_DIST_BUILD === '1';

const HINT = 'no dist/ build present — run `vite build` first (CI/integrator does)';

/*
 * Chat revamp entry budget (SPEC §1, §10.10): the whole revamp may add at most 1 kB to the
 * entry chunk. The baseline is the entry chunk at 05a40d1 (the revamp's branch point),
 * measured with `vite build` (file size on disk, as `statSync` reads it below).
 *
 * Rebased for the lazy MFA QR code. 05a40d1 as committed measures 396,537 B. Making the
 * login card's QR encoder a fail-soft `React.lazy` chunk (MfaSetupCard.tsx) moves
 * pre-revamp code out of the entry, and that saving must not become chat headroom. So
 * the baseline is 05a40d1 re-measured with only that change applied (its own vite
 * config): 391,893 B, which is 4,644 B less. The revamp stays capped at +1,024 B. Re-measure
 * the same way if another pre-revamp module leaves or joins the entry.
 *
 * Rebased for Round 12 (SPEC §6, WP-GEN-A). The round's features grew the entry from
 * 392,879 B (6769207, the round's branch point) to 399,967 B: +7,088 B, 8,074 B over the
 * 391,893 B baseline and 33 B under the 400,000 B ceiling. The growth: Remember me in
 * Login / auth / the api client (~2.8 kB), per-viewer preference writes (`patchMisc`,
 * reduced transparency) and the nav activity glyph in prefs.tsx / NavSidebar.tsx
 * (~2.6 kB), the chat activity store, glyph and title (~0.8 kB, SPEC D13: the only new
 * entry code the round planned) and the design foundations (ui-recipes, transparency,
 * overlay origins: ~0.9 kB net). WP-GEN-A then moved code first
 * paint never needs out of the entry, keeping every feature:
 *   - the command palette body (CommandPalette, cmdk, ui/command: ~20 kB) is a fail-soft
 *     lazy chunk AppShell mounts on the first Cmd/Ctrl-K or search click (its chunks are
 *     prefetched into the HTTP cache when the browser is idle, never imported early);
 *   - the Settings section metadata (settings-sections-meta + settings-dirty: ~15.5 kB)
 *     left with it, once the shell's unsaved-changes hook took `deepEqual` from the
 *     dependency-free lib/deep-equal.ts instead of settings-dirty.ts;
 *   - the shell's two Blob downloads (job artifacts, MFA recovery codes) now share
 *     lib/download-blob.ts, whose deferred revoke cannot cancel a download (+223 B).
 * Measured with `npm run build:app`: 365,547 B, 34,420 B less than before the pass. The
 * baseline is that measurement; later work keeps the +1,024 B budget over it.
 * The review fixes that keep a network blip from disabling search, Chat or Settings
 * spend ~1 kB of that budget: the retrying chunk loader and the prefetch-only warm in
 * soc/lazy-retry.ts, the build-written list of the palette's chunks (vite.config.ts
 * `chunkListPlugin`) and the palette's one-toast Reload path. With the rest of the
 * working tree at its state then, the entry measured 365,885 B before those fixes and
 * 366,517 B after them (`vite build`, the same way), 54 B under the budget.
 *
 * Rebased for the Round 12 final review (L3/L4). Two fixes that must run on first paint
 * took the entry to 367,234 B, 663 B over the budget (98078d4 re-measured 366,517 B the
 * same way, so the per-source deltas below are exact):
 *   - router.tsx +788 B: the same-page hash reconciliation (`samePageOpts`, `hashKeys`)
 *     that lets Back leave a report and keeps a Case Manager row change from erasing a
 *     drill-through. It runs synchronously on every hash change of the eager
 *     RouterProvider, so it cannot be a lazy chunk;
 *   - the `chat.read` relay, +124 B (chat-activity/store.ts, JobMonitor.tsx,
 *     useEventStream.ts): the shell's one stream hands the lazy activity observer the
 *     frames that clear an answer read on another console;
 *   - Login.tsx -209 B (Remember me tidy-up), others within ±20 B.
 * `optsFromHash` then read the same `hashKeys` table instead of its own per-key copy
 * (-397 B, one source of truth for the keys, validators and trim rule). Measured with
 * `vite build` that way: 366,837 B. A CI build stamps a 40-character commit and a build
 * time where a local build writes `unknown`, about 46 B more.
 *
 * Rebased for the Round 12 final polish (top bar, P1-shell-header-material) by exactly
 * the top bar's own first-paint bytes, +1,428 B, measured by building the same tree with
 * and without each file (`vite build`, the same way): AppShell.tsx +958 B (the bar's
 * container tiers, the page name's priority, the health pill's tooltip, the Console
 * controls sheet as the desktop overflow), DemoIndicator.tsx +439 B (its tooltip and the
 * muted-health note the health pill used to carry), SystemUpdateControl.tsx +31 B. The
 * bar is the first thing every page paints, so none of it can be a lazy chunk.
 *
 * Rebased again for the final top bar fixer by exactly its first-paint bytes, +2,738 B:
 * the same tree built with and without the change (`vite build`, the same way) measured
 * 371,445 B and 368,707 B. It is top-bar-fold.ts (the measured fold that lets crowded
 * chips give way before the search field drops under 11rem: the fold order, the six
 * literal fold classes, the measure and the hook), the search field's own-width tiers,
 * and the fold classes on each chip label. The fold must decide before first paint (a
 * lazy chunk would paint the overflowing bar first), so it cannot be split out. Other
 * work keeps the +1,024 B budget over 371,003 B.
 *
 * Rebased once for Round 14 (its SPEC §3.4 and E11, package R; the record is that SPEC's
 * §11.1 "Entry bundle" item). The round's spec commit and WP-0 (07a0a8f) measure
 * 371,876 B with `vite build`; WP-0, W1, W2a, W2b and W3 took the entry to 384,789 B.
 * Package R then moved what first paint never needs out of it, keeping every behaviour:
 *   - the collapsed rail's interaction layer (the group flyouts, their hover intent, the
 *     one rail tooltip and the handlers that drive them) is the lazy chunk
 *     nav-rail-interactions.tsx. nav-rail-loader.ts prefetches it into the HTTP cache when
 *     the browser is idle, loads it on the rail's first pointer move or focus, and replays
 *     that first interaction once the handlers attach: NavSidebar.tsx -4,744 B,
 *     nav-rail-tip.tsx -1,900 B, nav-hover-intent.ts -1,719 B, nav-rail-loader.ts
 *     +1,675 B, nav-shared.ts +295 B (helpers both halves share);
 *   - Field's two Settings row layouts are renderers in the lazy Settings primitives
 *     (pages/settings/field-layouts.tsx) that SettingRow hands to Field through
 *     FieldLayoutContext, so Login and Wizard, which import Field, never carry them:
 *     Field.tsx -1,380 B.
 * With +54 B of attribution drift on main.tsx, whose source did not change, that pass
 * measured 377,070 B (-7,719 B), with W1 (uncommitted then) in the tree. Its
 * growth over 371,876 B is +5,194 B, per file (each output byte mapped to its source
 * through the source map): nav-store.ts +2,125 (the rail state, open groups and
 * breadcrumb trail, hydrated synchronously so the rail never flashes), router.tsx +1,558
 * (the Round 14 deep-link keys and page redirects, validated on the eager first route),
 * nav-rail-loader.ts +1,675, platform-keys.ts +332, nav.ts +327, nav-shared.ts +295,
 * Field.tsx +215 (the row renderer hook), NavSidebar.tsx -710, AppShell.tsx -480,
 * registry.tsx -191, auth.tsx -120 and Login.tsx -110 (W1), ui/sheet.tsx +11, the
 * build-written chunk list +14, and +253 of attribution drift on files whose source did
 * not change (main.tsx +153, EmptyState.tsx +114, others -14). Each of those runs before
 * or during first paint. The baseline is that measurement; later work (W9b on Login and
 * Wizard, A7c on the stream channels) keeps the +1,024 B budget over it, and the
 * 400,000 B ceiling does not move. Package R's review fixes spent 162 B of that budget,
 * measured at 377,232 B: nav-rail-loader.ts +156 (a failed load is retried on a later
 * interaction after a pause, never on every pointer move) and NavSidebar.tsx +6 (a
 * grouped icon registers in a layout effect, before the replayed first interaction).
 *
 * Lowered at the Round 14 close (WP-GEN, the same SPEC item) from 377,070 B to the merged
 * entry, 336,216 B at 76b3cce: later packages moved 40,854 B out of first paint (the
 * first-run wizard's SourceEditor became lazy, retired client methods were removed), and a
 * baseline left at 377,070 B would let that much growth pass unseen. Per file over the
 * committed r6w-fix tree 537f5a6 (334,998 B): Wizard.tsx +958, nav-store.ts +239, nav.ts
 * +47, useDeploymentUpgrade.ts -17, Login.tsx -5, AppShell.tsx -2, NotificationBell.tsx -2.
 * The +1,024 B budget and the 400,000 B ceiling are unchanged.
 *
 * Round 15 (its SPEC §3.1, the entry package). The merged Wave 2 tree c3d7cd3 measured
 * 337,999 B: 836 B over the Round 14 entry (337,163 B at c4227bd) and 759 B over the
 * budget. Per file, through the source map: Wizard.tsx +693 (WP2: the D2.3 AI runtime
 * copy, the provider table and the readiness logic, eager because App.tsx imports the
 * wizard for the first-run boot), router.tsx +475 and case-tabs.ts +71 (WP6's retired tab
 * links; only WP6 changed router.tsx), registry.tsx -558 (WP3: the hidden duplicate
 * FEATURES entries removed, the Team activity child added), useEventStream.ts +14 (WP5's
 * `case.review` channel), +108 unmapped, and +33 of attribution drift on files whose
 * source did not change. The entry package then moved what first paint never needs out of
 * the wizard, keeping every behaviour: the AI runtime and review stages (KeysStep,
 * ReviewStep, ReadinessRow, KEY_FIELDS, PROVIDERS and their helpers) are the lazy chunk
 * pages/wizard/RuntimeReviewSteps.tsx, behind one lazy component for both stages. The
 * wizard prefetches it into the HTTP cache when the browser is idle after it mounts (a
 * prefetch, never an import, as lazy-retry.ts requires) and loads it when either stage is
 * reached, behind a LoadingState fallback; the stage heading takes focus once it mounts.
 * Measured with `npm run build:app`: 329,084 B (-8,915 B), per file: Wizard.tsx -6,091
 * (the idle warm's build-written chunk list is mapped to it), SecretField.tsx -1,842 and
 * Field.tsx -1,481 (the AI runtime stage's key fields were the entry's only path to
 * either: SecretField imports Field), pages/wizard/StepHeading.tsx +355 (the stage heading
 * both halves share, moved out of Wizard.tsx), +91 that the build writes without a mapping
 * (+100 for the three chunks the preload table now lists, -9 elsewhere), and +53 of
 * attribution drift on files whose source did not change (registry.tsx +71, main.tsx -18).
 * Lowered at the Round 15 integration (its SPEC §3.1 and §8.1, the one ratchet that item
 * allows) from 336,216 B to the integrated entry, 329,080 B with WP7 merged (WP7 itself
 * measured -4 B), so the 7,136 B the round moved out of first paint cannot be spent
 * unseen. The +1,024 B budget and the 400,000 B ceiling are unchanged.
 *
 * Round 16 (its SPEC §3.1 and §4.6 WP16, the one ratchet that item allows). The integrated
 * tree 9a94df2 measured 330,279 B with `npm run build:app`, 175 B over the 330,104 B budget:
 * +1,199 B over 329,080 B. Per file, through the source map: useEventStream.ts +2,346 (WP09's
 * one stream per page), Login.tsx +1,404 with LoginAuthBackdrop.tsx -5,380, ThemeModePill.tsx
 * -1,350 and ShineButton.tsx -436 (WP04's quiet sign-in), NavSidebar.tsx +958 (the AI count),
 * router.tsx +651, investigations/count.ts +370, whats-new/WhatsNewGate.tsx +359, Wizard.tsx
 * +355, sources-primary.ts +311, AppShell.tsx +289, semver.ts +262 with upstream-release.ts
 * -263, registry.tsx +234, theme.tsx +202, SystemUpdateControl.tsx +161, case-tabs.ts +93,
 * skip-link.ts +86, main.tsx +72, App.tsx +69, +372 unmapped and +34 of small drift. WP16P
 * then moved the case page's agent-step narration (agentStepFromFrame, appendAgentStep,
 * useAgentSteps) out of the shell's event stream module into lib/agentSteps.ts, which only the
 * lazy case activity feed imports (useEventStream.ts -461), and the confirm provider gained
 * its focus return (ConfirmDialog.tsx +259; main.tsx -9). Measured with `npm run build:app`:
 * 330,068 B, 36 B inside the old budget. The baseline was set to it: 988 B above the Round 15
 * baseline, the round's measured growth, so nothing more can be spent unseen. The +1,024 B
 * budget and the 400,000 B ceiling are unchanged.
 *
 * Round 16 package FXF. The fix packages merged on 39335e5 brought the entry, built stamped
 * as CI builds it (TLSOC_RELEASE_CHANNEL, TLSOC_BUILD_SHA and TLSOC_BUILD_DATE set, then
 * `vite build`), to 331,181 B: 89 B over the 331,092 B budget. The sign-in page imported the
 * two-factor setup card eagerly, so first paint carried the card, its QR encoder, the card
 * and checkbox primitives and the clipboard helper for a step few sign-ins reach. FXF loads
 * the card through retryingLoader when an enrollment starts, before the step shows, with a
 * plain line if the chunk cannot load. Measured the same way: 318,008 B (-13,173 B), per
 * file MfaSetupCard.tsx -10,094, ui/card.tsx -1,589, lib/clipboard.ts -1,146,
 * ui/checkbox.tsx -902, Login.tsx +349, registry.tsx +131 and under 10 B of drift elsewhere.
 * The baseline stayed at 330,068 B until the closing records: the ratchet belongs to the
 * round's records, not to a fix package.
 *
 * Round 16 closing records (its SPEC §8.1 "Entry bundle"). A11Y, the last package, left the
 * entry unchanged. The final tree 16ea902 measured 317,962 B with `npm run build:app` (318,008 B
 * stamped as CI builds it), so the baseline is lowered to it: 11,118 B below the Round 15
 * baseline of 329,080 B, and the 12,106 B that FXF and the round freed below 330,068 B cannot be
 * spent unseen. The +1,024 B budget and the 400,000 B ceiling are unchanged.
 */
const PRE_REVAMP_ENTRY_BYTES = 317_962;
const REVAMP_ENTRY_BUDGET_BYTES = 1_024;

function readHtml(): string {
  return fs.readFileSync(path.join(DIST, 'index.html'), 'utf8');
}
function readEntry(): string {
  const html = readHtml();
  const m = html.match(/src="\/assets\/(index-[^"]+\.js)"/);
  if (!m) throw new Error('could not find the entry chunk in dist/index.html');
  return fs.readFileSync(path.join(DIST, 'assets', m[1]), 'utf8');
}

/** Chunk file names the entry imports statically (`from"./x.js"`). */
function entryStaticImports(): string[] {
  return [...readEntry().matchAll(/from\s*["']\.\/([A-Za-z0-9._-]+\.js)["']/g)].map((mm) => mm[1]);
}

describe.runIf(REQUIRE_DIST)('first-paint bundle graph is checked on the built output', () => {
  it('a production build is present', () => {
    expect(HAS_DIST, 'REQUIRE_DIST_BUILD=1 but dist/index.html is missing: run `npm run build` first').toBe(true);
  });
});

describe.skipIf(!HAS_DIST && !REQUIRE_DIST)('first-paint bundle graph', () => {
  if (!HAS_DIST && !REQUIRE_DIST) it.skip(HINT, () => undefined);

  it('does NOT modulepreload recharts on first paint', () => {
    expect(readHtml()).not.toMatch(/modulepreload[^>]*recharts/);
  });

  it('does NOT modulepreload the motion.dev chunk (motion-*.js) on first paint', () => {
    // motion.dev lives in a LAZY `motion-*.js` chunk (manualChunks routes
    // node_modules/motion there). It must never be modulepreloaded from index.html —
    // it loads only when a lazy page/AppShell dynamic import pulls it.
    // (`motion-reduce` Tailwind utility classes are not chunk filenames.)
    expect(readHtml()).not.toMatch(/modulepreload[^>]*\/motion-[^"']+\.js/);
  });

  it('entry chunk does NOT statically import recharts (a lazy dynamic import is allowed)', () => {
    // A static `from"./recharts-*.js"` in the entry is the bug; a dynamic
    // `import("./recharts-*.js")` from a React.lazy chart page is fine.
    expect(readEntry()).not.toMatch(/from\s*["']\.\/recharts-[^"']+\.js["']/);
  });

  it('entry chunk does NOT statically import the motion.dev chunk (motion-*.js)', () => {
    // A static `from"./motion-*.js"` in the entry would put motion.dev on first paint;
    // a dynamic `import("./motion-*.js")` off a lazy page/AppShell is fine.
    expect(readEntry()).not.toMatch(/from\s*["']\.\/motion-[^"']+\.js["']/);
  });

  it('a LAZY motion-*.js chunk IS emitted (motion.dev is code-split, not on first paint)', () => {
    // Mirrors the recharts assertions above: the chunk must EXIST (proof the animation
    // layer shipped) but stay off the entry graph (the modulepreload + static-import +
    // "entry imports ONLY vendor chunks" assertions guard that it never rides first paint).
    const assets = fs.readdirSync(path.join(DIST, 'assets'));
    expect(assets.filter((f) => /^motion-[^/]+\.js$/.test(f)).length).toBeGreaterThan(0);
  });

  /* -------------------------------------------------------------------------- *
   * Round-5 Coupling-A — the FEATURES[]-derived ROUTES table + the settings-
   * sections meta split keep every page body (and the heavy Settings renderer
   * tree that the always-on CommandPalette used to drag in) OUT of the entry.
   * The entry had ballooned to ~537 kB; these assertions lock the shrink so a
   * future eager import of a page / settings section can't silently re-bloat it.
   * -------------------------------------------------------------------------- */

  it('the Explain kit and its builders stay off first paint (Round 16 SPEC §3.1, WP11)', () => {
    // The kit's hover hint and panel action, and a builder's hover line, are string
    // literals: their absence proves none of the kit is in the entry chunk.
    const entry = readEntry();
    for (const marker of ['Select it for the full calculation.', 'Copy calculation', 'Click for inputs.']) {
      expect(entry, `entry contains ${marker}`).not.toContain(marker);
    }
    const assets = fs.readdirSync(path.join(DIST, 'assets')).filter((f) => f.endsWith('.js'));
    const kit = assets.find((f) =>
      fs.readFileSync(path.join(DIST, 'assets', f), 'utf8').includes('Select it for the full calculation.'),
    );
    expect(kit, 'the Explain kit must be emitted in some lazy chunk').toBeDefined();
    expect(entryStaticImports()).not.toContain(kit);
    expect(readHtml()).not.toMatch(new RegExp(`modulepreload[^>]*${kit}`));
  });

  it('the Health page stays off first paint, in lazy chunks (Round 20, HEALTH SPEC A47)', () => {
    // Its toolbar's action and its read failure title are literals only the Health page
    // carries; the page is never preloaded.
    const entry = readEntry();
    const assets = fs.readdirSync(path.join(DIST, 'assets')).filter((f) => f.endsWith('.js'));
    for (const marker of ['Copy diagnostics', 'Could not read health']) {
      expect(entry, `entry contains ${marker}`).not.toContain(marker);
      const chunks = assets.filter((f) => fs.readFileSync(path.join(DIST, 'assets', f), 'utf8').includes(marker));
      expect(chunks.length, `${marker} is emitted in a lazy chunk`).toBeGreaterThan(0);
      for (const chunk of chunks) {
        expect(entryStaticImports()).not.toContain(chunk);
        expect(readHtml()).not.toMatch(new RegExp(`modulepreload[^>]*${chunk}`));
      }
    }
    const page = assets.find((f) => /^HealthSection-[^/]+\.js$/.test(f));
    expect(page, 'the Health page is its own lazy chunk').toBeDefined();
    // The eight groups are a second lazy chunk the page fetches in parallel with its first
    // read, so each Health chunk keeps the SPEC 9.4 budget (minified, uncompressed).
    const groups = assets.find((f) => /^HealthGroups-[^/]+\.js$/.test(f));
    expect(groups, 'the Health groups are their own lazy chunk').toBeDefined();
    for (const chunk of [page as string, groups as string]) {
      expect(fs.statSync(path.join(DIST, 'assets', chunk)).size, `${chunk} under 60 KB`).toBeLessThan(60_000);
      expect(entryStaticImports()).not.toContain(chunk);
      expect(readHtml()).not.toMatch(new RegExp(`modulepreload[^>]*${chunk}`));
    }
  });

  it('the two-factor setup card stays off first paint (Round 16, package FXF)', () => {
    // Its acknowledgment line is a string literal only the card carries. The sign-in page
    // loads the card for an enrollment step; nearly every sign-in never enrolls.
    const marker = 'I have saved my recovery codes';
    expect(readEntry()).not.toContain(marker);
    const card = fs.readdirSync(path.join(DIST, 'assets')).find((f) => /^MfaSetupCard-[^/]+\.js$/.test(f));
    expect(card, 'the card is its own lazy chunk').toBeDefined();
    expect(fs.readFileSync(path.join(DIST, 'assets', card as string), 'utf8')).toContain(marker);
    expect(entryStaticImports()).not.toContain(card);
    expect(readHtml()).not.toMatch(new RegExp(`modulepreload[^>]*${card}`));
  });

  it('the code step, the code entry and the drifting tiles stay off first paint (Round 17)', () => {
    // The sign-in page loads the backdrop with its startup probes and the code step when a
    // sign-in needs a second factor; neither is in the entry or preloaded with it. Their
    // visible strings are literals only those chunks carry.
    const assets = fs.readdirSync(path.join(DIST, 'assets'));
    for (const name of ['CodeStep', 'OtpCodeInput', 'LoginAuthBackdrop']) {
      const chunk = assets.find((f) => new RegExp(`^${name}-[^/]+\\.js$`).test(f));
      expect(chunk, `${name} is its own lazy chunk`).toBeDefined();
      expect(entryStaticImports()).not.toContain(chunk);
      expect(readHtml()).not.toMatch(new RegExp(`modulepreload[^>]*${chunk}`));
    }
    const entry = readEntry();
    for (const marker of ['Change account', 'Use a recovery code instead', 'data-login-ambient-grid']) {
      expect(entry, `entry contains ${marker}`).not.toContain(marker);
    }
  });

  it('the runbook trial view stays off first paint, in its own lazy chunk (Round 17)', () => {
    // The trial statement is a literal of the trial package only; the view's panel
    // titles are literals of the Trial view, which the editor loads only when opened.
    const entry = readEntry();
    for (const marker of ['A trial runs this runbook', 'Comparison, not cause', 'Not in the comparison']) {
      expect(entry, `entry contains ${marker}`).not.toContain(marker);
    }
    const assets = fs.readdirSync(path.join(DIST, 'assets'));
    const panel = assets.find((f) => /^TrialPanel-[^/]+\.js$/.test(f));
    expect(panel, 'the Trial view is its own lazy chunk').toBeDefined();
    expect(fs.readFileSync(path.join(DIST, 'assets', panel as string), 'utf8')).toContain('Not in the comparison');
    expect(entryStaticImports()).not.toContain(panel);
    expect(readHtml()).not.toMatch(new RegExp(`modulepreload[^>]*${panel}`));
    const statement = assets.filter(
      (f) => f.endsWith('.js') && fs.readFileSync(path.join(DIST, 'assets', f), 'utf8').includes('A trial runs this runbook'),
    );
    expect(statement.length, 'the trial statement is emitted in a lazy chunk').toBeGreaterThan(0);
    for (const name of statement) expect(entryStaticImports()).not.toContain(name);
  });

  it("Start runbook's picker stays off first paint (Round 21, RBT)", () => {
    // The In trial heading is a literal of the picker only (`runbooks/run/picker.ts`), which
    // the case page's lazy chunk loads.
    expect(readEntry(), 'entry contains the In trial heading').not.toContain('In trial (not published yet)');
    const { files } = firstPaintGraph();
    const dir = path.join(WEBUI_ROOT, 'src', 'soc', 'runbooks', 'run');
    const reached = [...files.keys()]
      .filter((file) => file.startsWith(`${dir}${path.sep}`))
      .map((file) => `${path.relative(WEBUI_ROOT, file)} (imported by ${files.get(file)})`);
    expect(reached, 'Start runbook modules on the first-paint graph').toEqual([]);
  });

  it('entry chunk is well under the pre-Coupling-A 537 kB (page bodies are lazy)', () => {
    const html = readHtml();
    const m = html.match(/src="\/assets\/(index-[^"]+\.js)"/);
    if (!m) throw new Error('could not find the entry chunk in dist/index.html');
    const bytes = fs.statSync(path.join(DIST, 'assets', m[1])).size;
    // Hard ceiling below the 537 777-byte regression. At the Round 14 close the entry
    // chunk is ~336 kB, so the headroom is ~64 kB; the recorded-baseline test below still
    // caps any growth at 1 kB. Keep the figure current when it moves.
    expect(bytes).toBeLessThan(400_000);
  });

  it('the chat revamp grows the entry chunk by at most 1 kB over the recorded baseline', () => {
    const html = readHtml();
    const m = html.match(/src="\/assets\/(index-[^"]+\.js)"/);
    if (!m) throw new Error('could not find the entry chunk in dist/index.html');
    const bytes = fs.statSync(path.join(DIST, 'assets', m[1])).size;
    // Chat, reports and the palette's chat entries reach the entry only as nav metadata
    // and `React.lazy` thunks; everything else lives in lazy chunks.
    expect(bytes - PRE_REVAMP_ENTRY_BYTES, `entry is ${bytes} B`).toBeLessThanOrEqual(REVAMP_ENTRY_BUDGET_BYTES);
  });

  it('the command palette body (cmdk) and the Settings section metadata stay off first paint', () => {
    // Round 12 WP-GEN-A: AppShell mounts the palette lazily; cmdk writes its `cmdk-*`
    // attribute names as string literals, so their absence proves cmdk is not in the entry.
    const entry = readEntry();
    expect(entry).not.toContain('cmdk-input');
    expect(entry).not.toContain('cmdk-item');
    const assets = fs.readdirSync(path.join(DIST, 'assets'));
    expect(assets.some((f) => /^CommandPalette-[^/]+\.js$/.test(f))).toBe(true);
    expect(readHtml()).not.toMatch(/modulepreload[^>]*CommandPalette/);
    // The Settings section metadata (settings-sections-meta, settings-dirty) rides only
    // with lazy chunks: never modulepreloaded, never a static import of the entry, and
    // none of its section keywords inside the entry itself.
    expect(readHtml()).not.toMatch(/modulepreload[^>]*settings-(?:sections-meta|dirty)/);
    const statics = entryStaticImports();
    expect(statics.filter((name) => /settings|CommandPalette|cmdk/i.test(name))).toEqual([]);
    expect(entry).not.toContain(SETTINGS_META_MARKER);
    const metaChunk = assets
      .filter((f) => f.endsWith('.js'))
      .find((f) => fs.readFileSync(path.join(DIST, 'assets', f), 'utf8').includes(SETTINGS_META_MARKER));
    expect(metaChunk, 'the Settings section metadata must be emitted in some lazy chunk').toBeDefined();
    expect(statics).not.toContain(metaChunk);
  });

  it("the rail's interaction layer and Field's Settings row layouts stay off first paint", () => {
    // Round 14 (SPEC §3.4, package R): the rail tooltip carries the `nav-rail-tip` test id
    // and the row layouts the `data-field-layout` attribute; neither may be in the entry.
    const entry = readEntry();
    expect(entry).not.toContain('nav-rail-tip');
    expect(entry).not.toContain('data-field-layout');
    const assets = fs.readdirSync(path.join(DIST, 'assets'));
    const layer = assets.filter((f) => /^nav-rail-interactions-[^/]+\.js$/.test(f));
    expect(layer, 'the rail interaction layer is its own lazy chunk').toHaveLength(1);
    expect(fs.readFileSync(path.join(DIST, 'assets', layer[0]), 'utf8')).toContain('nav-rail-tip');
    expect(readHtml()).not.toMatch(/modulepreload[^>]*nav-rail-interactions/);
    expect(entryStaticImports()).not.toContain(layer[0]);
    // The entry reaches it only through import(), and warms it with a build-written chunk
    // list (a prefetch into the HTTP cache, never an import: lazy-retry.ts).
    expect(entry).toMatch(new RegExp(`import\\(\\s*["']\\./${layer[0].replace(/\./g, '\\.')}["']\\s*\\)`));
    const lists = [...entry.matchAll(/\[(?:\\?"[A-Za-z0-9._-]+\.js\\?",?)+\]/g)]
      .map((mm) => mm[0].replace(/\\"/g, '"'))
      .filter((text) => text.includes('nav-rail-interactions-'));
    expect(lists, 'one chunk list naming the rail layer').toHaveLength(1);
    expect(JSON.parse(lists[0]) as string[]).toContain(layer[0]);
  });

  it('the entry prefetches exactly the palette chunks first paint lacks (a build-written list)', () => {
    // vite.config.ts `chunkListPlugin` replaces AppShell's `__CHUNK_LIST:` mark with the
    // palette chunk and its static imports, minus what the entry already loads. AppShell
    // warms them with <link rel="prefetch"> (lazy-retry.ts), never through import().
    const entry = readEntry();
    expect(entry).not.toContain('__CHUNK_LIST:');
    const lists = [...entry.matchAll(/\[(?:\\?"[A-Za-z0-9._-]+\.js\\?",?)+\]/g)]
      .map((mm) => mm[0].replace(/\\"/g, '"'))
      .filter((text) => text.includes('CommandPalette-'));
    expect(lists, 'one chunk list naming the palette chunk').toHaveLength(1);
    const listed = JSON.parse(lists[0]) as string[];
    const assets = fs.readdirSync(path.join(DIST, 'assets'));
    for (const name of listed) expect(assets, name).toContain(name);
    const holding = (marker: string) =>
      assets.filter((f) => f.endsWith('.js') && fs.readFileSync(path.join(DIST, 'assets', f), 'utf8').includes(marker));
    expect(listed.some((name) => /^CommandPalette-/.test(name))).toBe(true);
    expect(listed.some((name) => holding('cmdk-input').includes(name)), 'the cmdk chunk is listed').toBe(true);
    expect(listed.some((name) => holding(SETTINGS_META_MARKER).includes(name)), 'the Settings metadata chunk is listed')
      .toBe(true);
    const statics = entryStaticImports();
    expect(listed.filter((name) => statics.includes(name))).toEqual([]);
  });

  it("the entry's preload lists never repeat a chunk the entry already imports statically", () => {
    // vite.config.ts `resolvePreloadDependencies`: a chunk the entry imports statically
    // (react-vendor, radix, icons, utils) has loaded before any lazy import can run, so
    // listing it again in every page's preload list only grows first paint.
    const entry = readEntry();
    const statics = [...entry.matchAll(/from\s*["']\.\/([A-Za-z0-9._-]+\.js)["']/g)].map((mm) => `assets/${mm[1]}`);
    expect(statics.length).toBeGreaterThan(0);
    const table = entry.match(/m\.f=\[([^\]]*)\]/)?.[1] ?? '';
    expect(table.length).toBeGreaterThan(0);
    for (const name of statics) expect(table, name).not.toContain(`"${name}"`);
  });

  it('react-vendor carries no renderToStaticMarkup (react-dom/server stays out)', () => {
    // The HTML export is a string serialiser (BLOCKS.md amendment 8); react-dom/server in
    // the shared react-vendor chunk would ride every page.
    const vendors = fs.readdirSync(path.join(DIST, 'assets')).filter((f) => /^react-vendor-[^/]+\.js$/.test(f));
    expect(vendors.length).toBeGreaterThan(0);
    for (const f of vendors) {
      expect(fs.readFileSync(path.join(DIST, 'assets', f), 'utf8')).not.toContain('renderToStaticMarkup');
    }
  });

  it('entry chunk statically imports ONLY vendor chunks (no page/settings chunk)', () => {
    // Static `from"./<chunk>.js"` statements in the entry. The ONLY allowed static
    // app-graph imports are the shared vendor splits (react-vendor/radix/icons/utils);
    // any page or the settings-sections/Settings chunk being statically imported means
    // it rode into the first-paint bundle (the exact 537 kB regression).
    const entry = readEntry();
    const statics = [...entry.matchAll(/from\s*["']\.\/([A-Za-z0-9._-]+)\.js["']/g)].map(
      (mm) => mm[1],
    );
    const ALLOWED = /^(react-vendor|radix|icons|utils)-/;
    const offenders = statics.filter((name) => !ALLOWED.test(name));
    expect(offenders, `unexpected static entry imports: ${offenders.join(', ')}`).toEqual([]);
  });

  it("What's new: the notes, the dialog and the page stay off first paint (Round 16 §3.6)", () => {
    // The entry carries only the gate (a marker compare, the newest update id and one
    // import thunk). A notes string, the dialog's title and its test id live in lazy chunks.
    const entry = readEntry();
    const notes = readWhatsNewNotes();
    expect(entry).toContain(JSON.stringify(notes.latest).slice(1, -1));
    expect(entry).not.toContain(notes.releases[0].summary);
    expect(entry).not.toContain(notes.releases[0].updates[0].highlights[0].summary);
    expect(entry).not.toContain('Welcome to Agentic SOC');
    expect(entry).not.toContain('whats-new-dialog');
    expect(entry).not.toContain('whats-new-page');
    const assets = fs.readdirSync(path.join(DIST, 'assets'));
    const holding = (marker: string) =>
      assets.filter((f) => f.endsWith('.js') && fs.readFileSync(path.join(DIST, 'assets', f), 'utf8').includes(marker));
    expect(assets.some((f) => /^WhatsNew-[^/]+\.js$/.test(f)), 'a lazy WhatsNew page chunk').toBe(true);
    expect(holding('Welcome to Agentic SOC').length, 'the dialog is emitted in a lazy chunk').toBeGreaterThan(0);
    expect(holding(notes.releases[0].summary).length, 'the notes are emitted in a lazy chunk').toBeGreaterThan(0);
    const statics = entryStaticImports();
    for (const name of [...holding('Welcome to Agentic SOC'), ...holding(notes.releases[0].summary)]) {
      expect(statics, name).not.toContain(name);
      expect(readHtml()).not.toContain(name);
    }
  });

  it('the heavy Settings section tree is code-split out of the entry', () => {
    // The Settings renderer tree (BrandingEditor/RolesInner/DangerZone/…) lands in its
    // own chunk (today `settings-dirty-*.js`), NOT the entry. Assert such a chunk exists
    // and is a real (non-trivial) split — proof the CommandPalette no longer eager-imports
    // the component-bearing settings-sections module.
    const assets = fs.readdirSync(path.join(DIST, 'assets'));
    const settingsChunks = assets.filter((f) => /^(settings-dirty|Settings)-[^/]+\.js$/.test(f));
    expect(settingsChunks.length).toBeGreaterThan(0);
    const biggest = Math.max(
      ...settingsChunks.map((f) => fs.statSync(path.join(DIST, 'assets', f)).size),
    );
    expect(biggest).toBeGreaterThan(50_000);
  });

  // Round 21 package cases, in merge order: RBT's first, then UIL's, then each later
  // package's (SIGNOFF S18).
  it('the route outline is CSS keyed by the page id (UIL)', () => {
    // Round 21 (UIL-D2, UIL-D14): the entry pays for the outline's markup only; the per-page
    // geometry is CSS, and the page turn machinery and the page body frame stay lazy.
    const entry = readEntry();
    expect(entry).toContain('data-route-fallback');
    expect(entry).not.toContain('"data-loading-shape":"page"');
    const css = readHtml().match(/href="\/assets\/(index-[^"]+\.css)"/);
    expect(css, 'the entry stylesheet').not.toBeNull();
    expect(fs.readFileSync(path.join(DIST, 'assets', css![1]), 'utf8')).toContain('[data-route-fallback=');
    expect(entry, 'the page body frame').not.toContain('data-page-body-frame');
    const assets = fs.readdirSync(path.join(DIST, 'assets')).filter((f) => f.endsWith('.js'));
    const frame = assets.filter((f) => fs.readFileSync(path.join(DIST, 'assets', f), 'utf8').includes('data-page-body-frame'));
    // The page body frame is emitted (Cost, Standup, Models, Auto-tuning and the report use
    // it), in a chunk the entry never imports statically. The page turn machinery is a chunk
    // of its own that many lazy pages share: the entry may name it in its preload map, but
    // never imports it statically.
    expect(frame.length, 'a chunk carries the page body frame').toBeGreaterThan(0);
    const turns = assets.filter((f) => f.startsWith('RegionLoadingState-'));
    expect(entryStaticImports().filter((name) => frame.includes(name) || turns.includes(name))).toEqual([]);
  });

  it('the source and category marks and Browse connectors stay off first paint (SRC)', () => {
    // Round 21 (SRC SPEC 12, SRC-D24): no mark id reaches the entry, and Browse connectors is a
    // chunk of its own that nothing preloads at first paint.
    const entry = readEntry();
    const ids = [...SOURCE_MARK_CATALOG.map((m) => m.id), ...CATEGORY_MARK_CATALOG.map((m) => m.id)];
    expect(ids.length).toBe(41);
    expect(ids.filter((id) => entry.includes(id))).toEqual([]);
    const assets = fs.readdirSync(path.join(DIST, 'assets'));
    const browse = assets.filter((f) => /^BrowseConnectors-[^/]+\.js$/.test(f));
    expect(browse, 'a BrowseConnectors chunk').toHaveLength(1);
    expect(readHtml()).not.toContain(browse[0]);
    expect(entryStaticImports()).not.toContain(browse[0]);
  });

  it('the key guides stay off first paint (Round 21, KGD)', () => {
    // Round 21 (KGD SPEC 10): the trigger's words and the panel's stamp are literals of the
    // key guide modules only; the panel and the guide data are a lazy chunk of their own.
    const entry = readEntry();
    for (const marker of ['Where do I find this?', 'Checked on']) {
      expect(entry, `entry contains ${marker}`).not.toContain(marker);
    }
    const assets = fs.readdirSync(path.join(DIST, 'assets'));
    const panel = assets.find((f) => /^KeyGuidePanel-[^/]+\.js$/.test(f));
    expect(panel, 'the guide panel is its own lazy chunk').toBeDefined();
    expect(entryStaticImports()).not.toContain(panel);
    expect(readHtml()).not.toMatch(new RegExp(`modulepreload[^>]*${panel}`));
    expect(fs.statSync(path.join(DIST, 'assets', panel as string)).size).toBeLessThan(60_000);
    const { files } = firstPaintGraph();
    const dir = path.join(WEBUI_ROOT, 'src', 'soc', 'key-guides');
    const reached = [...files.keys()]
      .filter((file) => file.startsWith(`${dir}${path.sep}`))
      .map((file) => `${path.relative(WEBUI_ROOT, file)} (imported by ${files.get(file)})`);
    expect(reached, 'key guide modules on the first-paint graph').toEqual([]);
  });

  it('the fact words and the system states stay off the first-paint graph (Round 21 UIG1)', () => {
    // Round 21 (UIG1, SPEC section 9): the case fact words and the system row vocabulary are
    // imported by page chunks only, so the entry carries neither (0 B of the entry ledger).
    expect(readEntry(), 'entry contains the fact words').not.toContain('Confidence not recorded');
    const { files } = firstPaintGraph();
    const lazyOnly = [
      path.join(WEBUI_ROOT, 'src', 'soc', 'components', 'fact-words.tsx'),
      path.join(WEBUI_ROOT, 'src', 'soc', 'components', 'system-states.ts'),
    ];
    const reached = [...files.keys()]
      .filter((file) => lazyOnly.includes(file))
      .map((file) => `${path.relative(WEBUI_ROOT, file)} (imported by ${files.get(file)})`);
    expect(reached, 'lazy-only modules on the first-paint graph').toEqual([]);
    // They ride in chunks their pages already load (the fact words and the severity word in
    // `badges`, the system states in `ProvenanceTag`; `lazyHomeEdgesPlugin` in vite.config.ts),
    // so no chunk of their own adds a name to the entry's preload map.
    const assets = fs.readdirSync(path.join(DIST, 'assets')).filter((f) => f.endsWith('.js'));
    const own = assets.filter((f) => /^(fact-words|system-states|SeverityWord)-[\w-]+\.js$/.test(f));
    expect(own, 'a chunk of their own').toEqual([]);
  });

  it('the tour engine stays off first paint (Round 21, TOUR SPEC 12.4)', () => {
    // The entry carries only the gate's wake flag and one import thunk. The hosts module, the
    // start module and the tour host are lazy chunks; the host is never modulepreloaded and
    // never holds the release notes or the What's new host.
    const entry = readEntry();
    for (const marker of ['Close the tour', 'Guided tours', 'Take the tour']) {
      expect(entry, `entry contains ${marker}`).not.toContain(marker);
    }
    const assets = fs.readdirSync(path.join(DIST, 'assets'));
    const host = assets.find((f) => /^TourHost-[^/]+\.js$/.test(f));
    const hosts = assets.find((f) => /^OnboardingHosts-[^/]+\.js$/.test(f)) ?? assets.find((f) => /^entry-[^/]+\.js$/.test(f));
    expect(host, 'a lazy TourHost chunk').toBeDefined();
    expect(hosts, 'a lazy onboarding hosts chunk').toBeDefined();
    const statics = entryStaticImports();
    for (const name of [host, hosts] as string[]) {
      expect(statics, name).not.toContain(name);
      expect(readHtml()).not.toMatch(new RegExp(`modulepreload[^>]*${name.replace(/[.]/g, '\\.')}`));
    }
    const hostCode = fs.readFileSync(path.join(DIST, 'assets', host as string), 'utf8');
    const notes = readWhatsNewNotes();
    expect(hostCode, 'the tour chunk holds a release note').not.toContain(notes.releases[0].updates[0].highlights[0].summary);
    // The engine copy rides in the start module's chunk, which the host imports.
    const hostsCode = fs.readFileSync(path.join(DIST, 'assets', hosts as string), 'utf8');
    expect(`${hostCode}${hostsCode}`).toContain('Close the tour');
    const map = JSON.parse(fs.readFileSync(path.join(DIST, 'assets', `${host}.map`), 'utf8')) as { sources: string[] };
    expect(map.sources.filter((source) => /whats-new\/(WhatsNewHost|WhatsNewDialog|notes)\./.test(source))).toEqual([]);
  });

  it('runbook selection stays off first paint (Round 21, RBS)', () => {
    // Round 21 (R21-RBS SPEC 11): the selection kit (`soc/runbooks/selection/`) and the
    // Weighted score explanation (`lib/explain/selection.ts`) are reached only from lazy
    // chunks: Settings, the case page and the runbook editor. Their literals never reach the
    // entry, and none of their modules is on the first-paint graph.
    const entry = readEntry();
    for (const marker of ['Comparing needs permission to read runbooks and cases.', 'Each weight to 4 decimals half up']) {
      expect(entry, `entry contains ${marker}`).not.toContain(marker);
    }
    const { files } = firstPaintGraph();
    const dir = path.join(WEBUI_ROOT, 'src', 'soc', 'runbooks', 'selection');
    const builder = path.join(WEBUI_ROOT, 'src', 'lib', 'explain', 'selection.ts');
    const reached = [...files.keys()]
      .filter((file) => file.startsWith(`${dir}${path.sep}`) || file === builder)
      .map((file) => `${path.relative(WEBUI_ROOT, file)} (imported by ${files.get(file)})`);
    expect(reached, 'selection modules on the first-paint graph').toEqual([]);
    const assets = fs.readdirSync(path.join(DIST, 'assets'));
    const sheet = assets.find((f) => /^CompareMethodsSheet-[^/]+\.js$/.test(f));
    expect(sheet, 'Compare methods is its own lazy chunk').toBeDefined();
    expect(entryStaticImports()).not.toContain(sheet);
  });
});

/*
 * Search keywords only the Settings section metadata carries (settings-sections-meta.ts;
 * no other source module has them). Their absence from the entry chunk proves the module
 * stayed off first paint, whatever chunk Vite puts it in.
 */
const SETTINGS_META_MARKERS = ["'analysis bundle'", "'severity weight'"];
const SETTINGS_META_MARKER = readSettingsMetaMarker();

/** The generated What's new notes (scripts/build_release_notes.py), read from source. */
function readWhatsNewNotes(): {
  latest: string;
  releases: { summary: string; updates: { highlights: { summary: string }[] }[] }[];
} {
  const file = path.join(WEBUI_ROOT, 'src', 'soc', 'whats-new', 'release-notes.gen.json');
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function readSettingsMetaMarker(): string {
  const file = path.join(WEBUI_ROOT, 'src', 'soc', 'pages', 'settings', 'settings-sections-meta.ts');
  const text = fs.readFileSync(file, 'utf8');
  const marker = SETTINGS_META_MARKERS.find((m) => text.includes(m));
  // A renamed keyword must fail loudly here, never turn the bundle check into a no-op.
  if (!marker) throw new Error(`settings-sections-meta.ts no longer has ${SETTINGS_META_MARKERS.join(' or ')}`);
  return marker.slice(1, -1);
}

/*
 * The STATIC import graph of the first-paint entry (src/main.tsx), read from source: value
 * imports and re-exports only (`import type` / `export type` are erased, `import()` is a
 * lazy chunk). Runs without a build, so the CI test lane checks it too.
 */
function firstPaintGraph(): { files: Map<string, string>; packages: Map<string, string> } {
  const SRC = path.join(WEBUI_ROOT, 'src');
  const IMPORT_RE = /(?:^|[\n;])\s*(?:import|export)\s+(?!type\b)(?:[^'";]*?\s+from\s+)?['"]([^'"]+)['"]/g;
  const files = new Map<string, string>(); // file -> the file that first imported it
  const packages = new Map<string, string>();
  const resolve = (from: string, spec: string): string | null => {
    const bare = spec.split('?')[0];
    let base: string;
    if (bare.startsWith('@/')) base = path.join(SRC, bare.slice(2));
    else if (bare.startsWith('.')) base = path.resolve(path.dirname(from), bare);
    else return null;
    for (const candidate of [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts'), path.join(base, 'index.tsx')]) {
      if (/\.tsx?$/.test(candidate) && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
    }
    return null;
  };
  const start = path.join(SRC, 'main.tsx');
  const stack = [start];
  files.set(start, '');
  while (stack.length) {
    const file = stack.pop() as string;
    const text = fs.readFileSync(file, 'utf8');
    for (const match of text.matchAll(IMPORT_RE)) {
      const spec = match[1];
      if (!spec.startsWith('.') && !spec.startsWith('@/')) {
        const name = spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0];
        if (!packages.has(name)) packages.set(name, path.relative(WEBUI_ROOT, file));
        continue;
      }
      const target = resolve(file, spec);
      if (target && !files.has(target)) {
        files.set(target, path.relative(WEBUI_ROOT, file));
        stack.push(target);
      }
    }
  }
  return { files, packages };
}

describe('first-paint shell keeps the palette and Settings metadata lazy (source guard)', () => {
  const read = (...seg: string[]) => fs.readFileSync(path.join(WEBUI_ROOT, 'src', ...seg), 'utf8');

  it('no first-paint module statically imports the palette, cmdk or the Settings metadata', () => {
    const { files, packages } = firstPaintGraph();
    expect(files.size).toBeGreaterThan(20); // the walk really followed the entry graph
    const lazyOnly = [
      ['soc', 'components', 'CommandPalette.tsx'],
      ['ui', 'command.tsx'],
      ['soc', 'pages', 'settings', 'settings-sections-meta.ts'],
      ['soc', 'pages', 'settings-dirty.ts'],
      // Round 16 FXF: the sign-in page loads the two-factor setup card for an enrollment
      // step only.
      ['soc', 'components', 'MfaSetupCard.tsx'],
    ].map((seg) => path.join(WEBUI_ROOT, 'src', ...seg));
    const reached = lazyOnly
      .filter((file) => files.has(file))
      .map((file) => `${path.relative(WEBUI_ROOT, file)} (imported by ${files.get(file)})`);
    expect(reached, 'lazy-only modules on the first-paint graph').toEqual([]);
    expect(packages.has('cmdk') ? `cmdk (imported by ${packages.get('cmdk')})` : null).toBeNull();
  });

  it("no first-paint module statically imports the rail's interaction layer or the Settings row layouts", () => {
    // Round 14 (SPEC §3.4, package R): the collapsed rail's flyouts, hover intent and
    // tooltip load on the rail's first interaction; Field's Settings row layouts load with
    // the Settings primitives. Both stay off the static first-paint graph.
    const { files } = firstPaintGraph();
    const lazyOnly = [
      ['soc', 'components', 'nav-rail-interactions.tsx'],
      ['soc', 'components', 'nav-hover-intent.ts'],
      ['soc', 'components', 'nav-rail-tip.tsx'],
      ['soc', 'pages', 'settings', 'field-layouts.tsx'],
      ['soc', 'pages', 'settings', 'primitives.tsx'],
    ].map((seg) => path.join(WEBUI_ROOT, 'src', ...seg));
    const reached = lazyOnly
      .filter((file) => files.has(file))
      .map((file) => `${path.relative(WEBUI_ROOT, file)} (imported by ${files.get(file)})`);
    expect(reached, 'lazy-only modules on the first-paint graph').toEqual([]);
    // The navigation itself is on the graph, and reaches the layer only through import().
    expect(files.has(path.join(WEBUI_ROOT, 'src', 'soc', 'components', 'NavSidebar.tsx'))).toBe(true);
    const loader = read('soc', 'components', 'nav-rail-loader.ts');
    expect(loader).toMatch(/import\(\s*['"]\.\/nav-rail-interactions['"]\s*\)/);
    // The idle warm names the module the layer's chunk is built from (vite.config.ts fails
    // the build when no chunk is built from a __CHUNK_LIST mark).
    const mark = loader.match(/'__CHUNK_LIST:([^']+)__'/)?.[1];
    expect(mark).toBe('src/soc/components/nav-rail-interactions.tsx');
    expect(fs.existsSync(path.join(WEBUI_ROOT, mark as string))).toBe(true);
  });

  it("What's new reaches first paint only as the gate: the notes, host, dialog and page are lazy", () => {
    const { files } = firstPaintGraph();
    const gate = path.join(WEBUI_ROOT, 'src', 'soc', 'whats-new', 'WhatsNewGate.tsx');
    expect(files.has(gate), 'the gate is an entry module (App mounts it)').toBe(true);
    const lazyOnly = ['notes.ts', 'decide.ts', 'WhatsNewHost.tsx', 'WhatsNewDialog.tsx', 'ReleaseFigure.tsx']
      .map((name) => path.join(WEBUI_ROOT, 'src', 'soc', 'whats-new', name))
      .concat(path.join(WEBUI_ROOT, 'src', 'soc', 'pages', 'WhatsNew.tsx'));
    const reached = lazyOnly
      .filter((file) => files.has(file))
      .map((file) => `${path.relative(WEBUI_ROOT, file)} (imported by ${files.get(file)})`);
    expect(reached, "What's new modules on the first-paint graph").toEqual([]);
    for (const file of files.keys()) {
      expect(fs.readFileSync(file, 'utf8'), path.relative(WEBUI_ROOT, file)).not.toMatch(/release-notes\.gen\.json/);
    }
    // The gate loads the host only through import() of the What's new chunk, the same
    // thunk the registry route uses.
    expect(fs.readFileSync(gate, 'utf8')).toMatch(/import\('\.\.\/pages\/WhatsNew'\)/);
  });

  it('the guided tours reach first paint only as the gate: hosts, start module and host are lazy (Round 21)', () => {
    const { files } = firstPaintGraph();
    const tours = path.join(WEBUI_ROOT, 'src', 'soc', 'tours');
    const hosts = path.join(WEBUI_ROOT, 'src', 'soc', 'whats-new', 'OnboardingHosts.tsx');
    const onboarding = path.join(WEBUI_ROOT, 'src', 'soc', 'onboarding.ts');
    const reached = [...files.keys()]
      .filter((file) => file.startsWith(`${tours}${path.sep}`) || file === hosts || file === onboarding)
      .map((file) => `${path.relative(WEBUI_ROOT, file)} (imported by ${files.get(file)})`);
    expect(reached, 'tour modules on the first-paint graph').toEqual([]);
    const gate = fs.readFileSync(path.join(WEBUI_ROOT, 'src', 'soc', 'whats-new', 'WhatsNewGate.tsx'), 'utf8');
    // The gate reaches the hosts only through import(); the hosts reach the tour host only
    // through the start module's loader, an import() of the host chunk.
    expect(gate).toMatch(/import\('\.\/OnboardingHosts'\)/);
    expect(gate).not.toMatch(/tours\//);
    const entryModule = fs.readFileSync(path.join(tours, 'entry.ts'), 'utf8');
    expect(entryModule).toMatch(/import\('\.\/TourHost'\)/);
    expect(fs.readFileSync(hosts, 'utf8')).not.toMatch(/from '\.\.\/tours\/TourHost'/);
  });

  it('the Explain kit and the case narration helpers stay off the first-paint graph (Round 16 §3.1)', () => {
    const { files } = firstPaintGraph();
    const SRC = path.join(WEBUI_ROOT, 'src');
    const lazyDirs = [path.join(SRC, 'design-system', 'explain'), path.join(SRC, 'lib', 'explain')];
    const lazyFiles = [path.join(SRC, 'lib', 'agentSteps.ts')];
    // `lib/format.ts` re-exports the one rounding rule; the bundler binds a re-export at its
    // importer, so the rounding module rides the lazy chunks that use it (the dist check
    // above reads the built entry).
    const reExported = [path.join(SRC, 'lib', 'explain', 'rounding.ts')];
    const reached = [...files.keys()]
      .filter((file) => !reExported.includes(file))
      .filter((file) => lazyFiles.includes(file) || lazyDirs.some((dir) => file.startsWith(`${dir}${path.sep}`)))
      .map((file) => `${path.relative(WEBUI_ROOT, file)} (imported by ${files.get(file)})`);
    expect(reached, 'lazy-only modules on the first-paint graph').toEqual([]);
    // The page's one event stream is a shell module; the case page's agent-step narration
    // (parsing and buffering `agent.step` frames) is not, so no first-paint module defines it.
    for (const file of files.keys()) {
      expect(fs.readFileSync(file, 'utf8'), path.relative(WEBUI_ROOT, file)).not.toMatch(
        /export function (agentStepFromFrame|appendAgentStep|useAgentSteps)\b/,
      );
    }
  });

  it('no module of the runbook trial package is on the first-paint graph (Round 17)', () => {
    const { files } = firstPaintGraph();
    const dir = path.join(WEBUI_ROOT, 'src', 'soc', 'runbooks', 'trial');
    const reached = [...files.keys()]
      .filter((file) => file.startsWith(`${dir}${path.sep}`))
      .map((file) => `${path.relative(WEBUI_ROOT, file)} (imported by ${files.get(file)})`);
    expect(reached, 'trial modules on the first-paint graph').toEqual([]);
    // The editor reaches the Trial view only through React.lazy.
    const editor = fs.readFileSync(path.join(WEBUI_ROOT, 'src', 'soc', 'runbooks', 'editor', 'RunbookEditor.tsx'), 'utf8');
    expect(editor).toMatch(/React\.lazy\(\(\) => import\('\.\.\/trial\/TrialPanel'\)\)/);
    expect(editor).not.toMatch(/^import[^;]*from '\.\.\/trial\/TrialPanel';/m);
  });

  it('no first-paint module imports the category marks or the preset helpers (Round 21 SRC)', () => {
    const { files } = firstPaintGraph();
    const banned = [
      path.join(WEBUI_ROOT, 'src', 'design-system', 'category-mark.tsx'),
      path.join(WEBUI_ROOT, 'src', 'design-system', 'assets', 'category-marks.ts'),
      path.join(WEBUI_ROOT, 'src', 'soc', 'sources', 'presets.ts'),
    ];
    const reached = banned.filter((file) => files.has(file)).map((file) => `${path.relative(WEBUI_ROOT, file)} (imported by ${files.get(file)})`);
    expect(reached).toEqual([]);
  });

  it('AppShell reaches the command palette only through import()', () => {
    const text = read('soc', 'AppShell.tsx');
    // A type-only import is erased; a value import would put cmdk back on first paint.
    expect(text).not.toMatch(/^import\s+(?!type\b)[^;]*['"]\.\/components\/CommandPalette['"]/m);
    expect(text).toMatch(/import\(\s*['"]\.\/components\/CommandPalette['"]\s*\)/);
  });

  it('AppShell warms the palette with a prefetch of its build-written chunk list, never import()', () => {
    const text = read('soc', 'AppShell.tsx');
    const warm = text.match(/function warmCommandPalette\(\)[^{]*\{([\s\S]*?)\n\}/)?.[1] ?? '';
    expect(warm).toContain('prefetchChunks(');
    expect(warm).not.toMatch(/loadCommandPalette|import\(/);
    // The mark names the module the palette chunk is built from (vite.config.ts fails the
    // build when no chunk is built from it).
    const mark = text.match(/'__CHUNK_LIST:([^']+)__'/)?.[1];
    expect(mark).toBe('src/soc/components/CommandPalette.tsx');
    expect(fs.existsSync(path.join(WEBUI_ROOT, mark as string))).toBe(true);
  });

  it('the eager draft hook takes deepEqual from the dependency-free lib module', () => {
    const text = read('soc', 'hooks', 'useDirtyDraft.ts');
    expect(text).toMatch(/from\s+['"]@\/lib\/deep-equal['"]/);
    expect(text).not.toMatch(/from\s+['"][^'"]*settings-dirty['"]/);
  });
});

describe('report exports stay off react-dom/server (source guard)', () => {
  it('no module under src/ imports react-dom/server', () => {
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (['node_modules', 'dist', '__tests__', 'test'].includes(entry.name)) continue;
          walk(full);
        } else if (/\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) {
          if (/['"]react-dom\/server(?:\.[a-z]+)?['"]/.test(fs.readFileSync(full, 'utf8'))) {
            offenders.push(path.relative(WEBUI_ROOT, full));
          }
        }
      }
    };
    walk(path.join(WEBUI_ROOT, 'src'));
    expect(offenders).toEqual([]);
  });

  it('the export modules load lazily, never from the eager shell', () => {
    const EAGER = ['soc/App.tsx', 'soc/AppShell.tsx', 'soc/registry.tsx', 'soc/components/CommandPalette.tsx', 'soc/components/NavSidebar.tsx'];
    for (const rel of EAGER) {
      const full = path.join(WEBUI_ROOT, 'src', rel);
      if (!fs.existsSync(full)) continue;
      const text = fs.readFileSync(full, 'utf8');
      // Only `import()` may reach the report UI; a static `from '…/chat/report/…'` may not.
      expect(text, rel).not.toMatch(/\bfrom\s+['"][^'"]*chat\/report[^'"]*['"]/);
    }
  });
});

describe('eager login chain does not pull framer-motion (source guard)', () => {
  // loginParts.tsx is the sole framer-motion importer AND is statically reachable
  // from the eager Login page. If anyone re-adds the dependency here, the login
  // screen would drag framer-motion back onto first paint.
  it('loginParts.tsx imports neither framer-motion nor any other animation lib', () => {
    const src = fs.readFileSync(
      path.join(WEBUI_ROOT, 'src', 'soc', 'components', 'auth', 'loginParts.tsx'),
      'utf8',
    );
    // No `import ... from 'framer-motion'` anywhere in the eager login part.
    expect(src).not.toMatch(/\bfrom\s+['"]framer-motion['"]/);
    expect(src).not.toMatch(/\bimport\(\s*['"]framer-motion['"]\s*\)/);
  });

  it('the eager App/Login/Wizard/AppShell/NavSidebar chain never STATICALLY imports motion.dev', () => {
    // motion.dev (`motion` / `motion/react` / `motion/react-m`) must be reached ONLY from
    // lazy chunks. AppShell may DYNAMICALLY `import('./components/motion/RouteMotion')` (a
    // local path, not the `motion` package) and hold a TYPE-ONLY import of its props; both
    // are elided/lazy. Any STATIC `from 'motion…'` on this eager chain would drag the
    // motion.dev runtime onto the entry chunk (the exact first-paint regression).
    const EAGER = [
      ['soc', 'App.tsx'],
      ['soc', 'AppShell.tsx'],
      ['soc', 'registry.tsx'],
      ['soc', 'components', 'NavSidebar.tsx'],
      ['soc', 'pages', 'Login.tsx'],
      ['soc', 'pages', 'Wizard.tsx'],
      ['soc', 'components', 'auth', 'loginParts.tsx'],
      // Statically imported by Login.tsx, so on the eager chain too. The sign-in page
      // animates with CSS only (theme.css); this keeps it that way.
      ['soc', 'components', 'auth', 'login.api.ts'],
      ['soc', 'components', 'auth', 'ShineButton.tsx'],
      // Lazy, but loaded by the sign-in page itself (Round 17): the drifting tiles and
      // the code step animate with CSS transitions and timers only, never `motion`.
      ['soc', 'components', 'auth', 'LoginAuthBackdrop.tsx'],
      ['soc', 'components', 'auth', 'CodeStep.tsx'],
      ['soc', 'components', 'auth', 'OtpCodeInput.tsx'],
    ];
    // The `motion` PACKAGE specifier only — local `@/soc/components/motion` /
    // `./components/motion/*` imports start with `@`/`.` and never match.
    const STATIC_PKG = /\bfrom\s+['"]motion(?:\/[^'"]*)?['"]/;
    const DYNAMIC_PKG = /\bimport\(\s*['"]motion(?:\/[^'"]*)?['"]\s*\)/;
    const offenders: string[] = [];
    for (const seg of EAGER) {
      const full = path.join(WEBUI_ROOT, 'src', ...seg);
      if (!fs.existsSync(full)) continue;
      const text = fs.readFileSync(full, 'utf8');
      if (STATIC_PKG.test(text) || DYNAMIC_PKG.test(text)) offenders.push(seg.join('/'));
    }
    expect(offenders, `eager files importing the motion.dev package: ${offenders.join(', ')}`).toEqual(
      [],
    );
  });

  it('framer-motion is not imported anywhere under src/', () => {
    // Walk the source tree; assert framer-motion has no remaining importers (Option A
    // removed it outright). This is the strongest lock against silent re-introduction.
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          // Skip build/dep output and test code (tests reference the string by name).
          if (['node_modules', 'dist', '__tests__', 'test'].includes(entry.name)) continue;
          walk(full);
        } else if (/\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) {
          const text = fs.readFileSync(full, 'utf8');
          if (/['"]framer-motion['"]/.test(text)) offenders.push(path.relative(WEBUI_ROOT, full));
        }
      }
    };
    walk(path.join(WEBUI_ROOT, 'src'));
    expect(offenders).toEqual([]);
  });
});
