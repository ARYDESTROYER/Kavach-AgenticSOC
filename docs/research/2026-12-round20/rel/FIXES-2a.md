# REL part 2a: the code fixes that do not wait for the records

Three fixes the orchestrator named for part 2a ("State after HEALTH and REL part 1"), built on
branch `r20/rel-fixes` from `34bbae47`, one focused commit each, each with a test that fails
without it. No record file is touched: the lines part 2a needs are at the end, and no committed
figure is retaken (part 2a reruns the whole screenshot pipeline).

## 1. One rule above the setup wizard's source flow

**What was wrong.** On the Data sources stage the stage heading draws a rule under its title.
While the Add a source flow is open, the saved list is hidden and the flow's section drew a top
rule of its own (`border-t pt-6`), so two rules framed an empty band about 32 CSS pixels tall
above "New source" (and above "Edit source" when a saved source is edited). It showed with no
saved source, with one and with several, because the list is never drawn beside the flow.

**What changed.** `webui/src/soc/pages/Wizard.tsx`: the flow's section has no rule or padding of
its own; the heading's rule is the one above it, 32 pixels over the eyebrow. The saved list
keeps its own frame (`divide-y border-y`) while the flow is closed, and the empty state ("Start
with one data source") keeps its two rules, which frame content.

**Test.** `webui/src/soc/pages/__tests__/Wizard.sources-rule.round20.test.tsx` counts every
element that draws a horizontal rule above the flow's eyebrow: with no source saved (Add your
first source), with one (Add source) and with several (Edit). Three of its four tests fail
without the fix; the fourth pins the saved list's frame. The existing wizard and Add a source
tests pass (11 files, 97 tests).

**Checked.** A fresh backend and the Console, with 0, 1 and 3 saved sources, the list and the
flow, light and dark, 1440 by 900 and 390 wide (24 captures under the session's
`round20/shots/REL-fixes/`, `wizard-sources-*`). In every flow capture one rule sits above the
eyebrow (computed styles: the rule at 208 pixels and the eyebrow at 240 on the desktop, 306 and
338 on a phone). The entry chunk, built stamped as CI builds it, reads 317,200 B against
317,240 B without the fix (40 B smaller), inside the 318,986 B budget; the first-paint test
passes 34 of 34 on that build.

**Figures it changes.** `install-04a-choose-connector`, `install-04b-connect`,
`install-04c-test`, `install-04d-choose-data` and `install-04e-review`: the flow sits 25 CSS
pixels higher with one rule above it, so their callouts move with it. `install-04f-source-saved`
(the saved list, flow closed) does not change.

## 2. A Demo that `run-demo.sh` starts has no cache server (HEALTH HX-11)

**Why it read unreachable.** `scripts/run-demo.sh` starts uvicorn directly, without Compose.
With no `REDIS_URL` set, the backend uses its built-in cache address `redis://redis:6379/0`
(`backend/app/config.py`), which names the Compose service. The Compose files set the address
themselves (`REDIS_URL=${TLSOC_REDIS_URL:-redis://tlsoc-redis:6379/0}`), so only a laptop run
inherited the Compose-only default: the cache never connected, `cache_unreachable` read "The
cache server is not answering" and the Demo's Health page read Degraded.

**What changed.** The script, not the backend: it exports an empty `REDIS_URL` unless the
operator named a cache server, through `TLSOC_REDIS_URL` (mapped to `REDIS_URL`, as the script
maps the auth knobs), `REDIS_URL` in the environment (in any case, since the backend reads its
settings case-insensitively), or `REDIS_URL` in `backend/.env` (which the backend reads from its
working folder and an exported value would override, so the script leaves it alone). An empty
address is "no cache server" (`Cache.status()["configured"]` is false), so Health reads the note
"No cache server is configured". The banner adds `Cache:` with "this server's memory (set
TLSOC_REDIS_URL to use a cache server)" or "the cache server you configured", never the address,
which may carry a password. The backend default and the Compose files are unchanged, so a real
deployment behaves as before. `DEMO.md` says how to use a cache server with the demo.
An empty value the operator set (`REDIS_URL=` in the environment, or `REDIS_URL=`,
`REDIS_URL=""` or a bare comment in `backend/.env`) names no cache server, so the banner says
the cache is in memory (a follow-up commit; the first version named a configured cache server
for it).

**Test.** `backend/tests/test_round20_rel_demo_cache.py` runs the real script in a mirror
checkout whose `python` and `npm` are stubs (the stub backend records what uvicorn would receive,
then exits, which ends the script's supervision): nothing set gives an empty address and the
memory banner; `TLSOC_REDIS_URL` reaches the backend and is never printed; an operator
`REDIS_URL` (set or explicitly empty) is left as it is; a `REDIS_URL` line in `backend/.env`
(either case, with or without `export`) leaves the environment unset; a lowercase `redis_url`
in the environment is left to the backend; an empty value in the environment or in
`backend/.env` gives an empty address and the memory banner. One test pins the backend's
reading: an empty address is no cache server, and the default is still the Compose address.
Twelve tests: eleven fail against the script before the fix (it printed no `Cache:` line, and
with nothing set it passed no address, so the backend took the Compose one), and the five
empty-value tests fail against the fix's first version; only the test of the backend's reading
passes against both. `bash -n` passes; ShellCheck is not installed here and CI runs only
`bash -n` on scripts.

**Checked.** On the seeded Demo started by the fixed script: `GET /api/health/runtime` carries
`cache_memory_only` ("No cache server is configured", a note) and no `cache_unreachable`, the
caches section is OK with `configured: false`, and the page reads Healthy with three notes
(state kept in memory, Demo mode is on, no cache server). Captures, light and dark, 1440 by 900
and 390 wide, with the caches group in view: `health-after-*` under the same folder. The Caches
row reads "This server's memory (no cache server configured)".

**The screenshot pipeline's fresh scene too** (review REL2A-R1). The fresh scene starts its
backend under uvicorn without `run-demo.sh`, with only the allowlisted environment, so it also
took the Compose-only address, and part 2a plans a Help Center figure from that scene
(`health-degraded`, REL SPEC section 5.2). `scripts/screenshots/take.py` now builds that
backend's environment in one helper, `fresh_backend_env`, which sets `REDIS_URL` empty whatever
the caller has set; `docs/development/screenshots.md` says so. The test
`test_the_fresh_backend_has_no_cache_server` in `backend/tests/test_round20_rel_screenshots.py`
pins the empty address, that no caller cache variable gets through, that the scene starts its
backend with the helper, and that the backend reads the address as no cache server; it fails
against the script before this change. Checked by starting the fresh scene's backend with the
helper's environment, before setup: Health read Degraded with one check needing attention
(state kept in memory) and the note "No cache server is configured", caches `configured:
false`; the same backend without `REDIS_URL` read Degraded with two (and `cache_unreachable`
"The cache server is not answering", `configured: true`, `connected: false`), which is what the
review reproduced.

**Figures it changes.** Every Health figure taken from a Demo the script starts:
`health-light` and `health-dark` now read Healthy with three notes and Caches OK ("Memory only"),
not Degraded with the cache server problem; `health-phone-light` likewise;
`health-degraded-dark` (the Demo turned off on the in-memory store) loses its cache problem and
reads Degraded with two checks needing attention (state kept in memory, investigations cannot
call a model) and the cache note. `health-copy-dialog-light` changes in the summary's cache
figures. Part 2a's `health-degraded` (the Help Center figure from the fresh scene after launch)
depends on the fresh scene change: with setup finished and no provider key it should read as
`health-degraded-dark` does (two checks, state kept in memory and investigations cannot call a
model, and the cache note), not with a third about the cache server; the after-launch reading
follows from the Health rules and was not captured here. No README or install figure shows
the cache.

## 3. The Help Center draws the Console's self-hosted fonts

**What was wrong.** `docs/stylesheets/extra.css` named Space Mono (text and code) and Unbounded
(headings and the channel banner), and `overrides/main.html` fetched them from
`fonts.googleapis.com` and `fonts.gstatic.com`. The bundle ships no font (`font: false`), so an
offline or air-gapped install, and every capture, drew the fallback fonts, and an online one
asked a third-party host for them on every page.

**What changed.** The Help Center now ships the Console's own faces in
`docs/stylesheets/fonts/`: the unchanged Fontsource WOFF2 files the Console already bundles
(`@fontsource/jetbrains-mono` and `@fontsource-variable/inter` 5.2.8, in the Console's lockfile,
so no new dependency), with their SIL Open Font License texts. JetBrains Mono 400, 400 italic, 500
and 700, Latin and Latin Extended, keeps the shell's monospace voice for text and code; Inter
(variable, Latin only, since it sets English headings) replaces Unbounded. Two tokens,
`--tlsoc-font-mono` and `--tlsoc-font-display`, carry the Console's fallback stacks, and every
`font-family` in the stylesheet names one of them. The page head preloads the body face and names
no font host. Heading tracking moves from -0.03em (set for the wide Unbounded) to -0.02em, and
the page footer title's to -0.01em. 166 KB of fonts in all (Inter 48 KB); a page fetches only the
faces it draws, five files on the pages checked.

The README's third-party notices now say the Help Center ships copies of the same font files
in `docs/stylesheets/fonts/`, beside their licence texts (a follow-up commit).

**Test.** `scripts/test_docs_theme.py` pins the two faces, the nine files and their licences,
the tokens, and the absence of any font host or remote `url()` in the stylesheet, the override
and the built page, and that the build carries the files. Three of its five tests fail without
the change.

**Checked.** `npm run build` (the Help Center bundle and the app), `npm run docs:check`,
`python3 scripts/check_docs.py` (93 public pages), `scripts/test_build_docs_bundle.py`, and
`check-help-center-fonts.mjs` (this folder) against the served bundle in Chromium: three pages,
light and dark, 1440 by 900 and 390 wide. Every font file came from the page's own origin
(answered 200), and Chromium's `CSS.getPlatformFontsForNode` reports paragraphs, bold text and
code drawn in the web font JetBrains Mono, and the headings and the channel banner in the web
font Inter. Captures: `help-center-*` under the same folder.

**Figures it changes.** `help-center` (README, INSTALL.md and the install page): body text in
JetBrains Mono and headings in Inter instead of the fallback faces. A Console figure that shows
no Help Center page does not change.

## Review of these fixes

- **REL2A-R1, fixed.** The screenshot pipeline's fresh scene still handed its backend the
  Compose-only cache address, which part 2a's `health-degraded` figure would have shown. Fixed
  in `scripts/screenshots/take.py` with a test (section 2, "The screenshot pipeline's fresh
  scene too").
- **REL2A-R2, fixed.** This record said five of the twelve cache tests fail without the fix;
  eleven do (section 2, "Test"), confirmed by running the test file against the script before
  the fix, against the fix's first version and against the branch head.

## Seen while fixing (for their owners)

- **The Help Center's diagrams load Mermaid from unpkg.com.** Material for MkDocs fetches
  `https://unpkg.com/mermaid@11/dist/mermaid.min.js` on the three pages with a `mermaid` fence
  (the home page, the release channels page and the ingestion architecture page), so an
  offline or air-gapped install shows the diagram's source, and an online one asks a
  third-party script host. It is not a font, so it is outside this fix;
  the font check lists it without failing.
- **The Console build warns about an ambiguous class.** `npm run build` prints Tailwind's
  "The class `motion-safe:delay-[350ms]` is ambiguous" for
  `webui/src/soc/chat/workspace/ChatWorkspace.tsx` (CHATUI): the arbitrary delay matches both
  the transition and the animation delay utilities. The build still passes; CHATUI or the
  integration can name the one it means.

## Records for part 2a

Lines for `CHANGELOG.md` under `[Unreleased]`, beside the Round 20 entries:

- **Fixed.** The setup wizard's Data sources stage draws one rule above the Add a source flow;
  a second rule framed an empty band above "New source" (and "Edit source").
- **Fixed.** A demo started with `scripts/run-demo.sh` keeps its cache in the backend's memory
  unless you set `TLSOC_REDIS_URL` or `REDIS_URL` (in the environment or `backend/.env`), so
  Settings → Organization → Health reads "No cache server is configured" instead of reporting the
  Compose-only cache address as a cache server that is not answering. The startup banner says
  where the cache lives. A Compose deployment is unchanged.
- **Fixed (Help Center).** The Help Center draws the Console's self-hosted JetBrains Mono and
  Inter, shipped beside its stylesheet with their SIL Open Font License texts, instead of naming
  Space Mono and Unbounded, which it fetched from Google Fonts; it asks no font host, so an
  offline install looks the same as an online one.

For `AGENTS.md` section 4, the `docs/` entry: "`stylesheets/fonts/` (Round 20: the Help
Center's self-hosted JetBrains Mono and Inter, the Console's Fontsource WOFF2 files, with their
SIL Open Font License texts)".

For the HEALTH release figures (HEALTH `AS-BUILT.md`, "Screenshots"), once retaken: the alt
texts of `health-light`, `health-dark` and `health-phone-light` read Healthy with three notes
(state kept in memory, Demo mode is on, no cache server is configured) and Caches OK, not
Degraded with the cache server problem; `health-degraded-dark` reads Degraded with two checks
needing attention (state kept in memory, investigations cannot call a model). Part 2a's new
Help Center figure `health-degraded` (the fresh scene after launch) should read the same: two
checks needing attention and the note that no cache server is configured, never a cache server
that is not answering. The fixer's request to add a strip-tile hover limitation is unaffected.

For known limitations, if the owner does not fix it before the freeze: "The Help Center's
diagrams load their renderer from a public script host, so an offline install shows each
diagram's source instead of the drawing."

What's new: none of the three earns a highlight of its own; the wizard and Help Center lines can
join a "Smaller fixes" line if the Round 20 update has one.
