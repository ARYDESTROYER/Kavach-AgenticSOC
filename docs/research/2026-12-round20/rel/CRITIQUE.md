# REL SPEC: independent critique

Critic's review of `docs/research/2026-12-round20/rel/SPEC.md` (the release readiness package for
0.2.1 on `main`). Method: read the SPEC in full and its prototype (`prototype/es_stub.py`,
`prototype/hosts_shim/sitecustomize.py`, `prototype/walk-add-source.mjs`), looked at the nine
spec-phase screenshots, and checked the SPEC's claims against the code, the release machinery
(`scripts/check_version.py`, `scripts/build_release_notes.py`, `.github/workflows/*.yml`,
`scripts/rollback_lane.py`), the Console's What's new code, the other four Round 20 specs as they
stand now (LOGS, HUNT, CHATUI and HEALTH were revised after REL was written) and the design
standard. Line numbers are as of branch `claude/round20` at `92ace0fe`; spec line numbers in the
other packages drift while they are revised, so those are cited by section where they move.

Verdict: the release plan is careful and mostly correct about the machinery (`check_version`
contexts, the tree-replacement promotion, the tag commands, the frozen records, the What's new
generator limits). The weak parts are the screenshot pipeline's hardest scene, which as specified
cannot produce its central figure, its isolation and privacy guarantees, the completeness of the
release-status flip list, the timing and coverage of the rollback lane, and hand-off lists that
were written before the package specs settled.

Counts: 1 blocker, 9 major, 13 minor.

Many facts held when checked: `check_version.py:95-105` (release contexts), `:184-254` (release
guards), `:844-882` (seven page markers); `build_release_notes.py:87-101` (limits), `:420-428`
(date order), `:531-532` (featured needs both themes), `:691-696` (date headings);
`decide.ts:33` and `:53-57`; `decide.test.ts:124-180`; `release.yml:39-40`; the PEM fix at
`backend/app/es/client.py:67-94`; the SSO callback at `backend/app/api/routes.py:6193-6197`;
`backend/Dockerfile:57`; `UPDATER_VERSION` at `updater/agentic_soc_updater/__init__.py:6` (0.2.0
at the tag); the OpenSearch and Wazuh status at `COMPATIBILITY.md:62-69`; every `INSTALL.md` and
`README.md` line in the audit tables; the What's new character counts in section 10.3; the
rollback lane fetching an unreachable pin (`scripts/rollback_lane.py:615-630`, CI checks out full
history at `.github/workflows/ci.yml:478-483`). The prototype's processes are gone.

---

## Blocker

### 1. Blocker: the TLS stand-in produces a Test figure that fails the SPEC's own privacy scan and shows a false certificate warning

**Evidence.**

- REL-D4 (`SPEC.md:89-98`) moves the fresh scene from the prototype's `http://elasticsearch:9200`
  to `https://elasticsearch:9200`, with a getaddrinfo shim that answers the name with the stub's
  loopback address. Over `https`, check C1 passes with the summary
  `"elasticsearch" resolves to 127.0.0.1; port 9200.` (`backend/app/engine/source_test.py:731`).
  Over `http` that sentence is replaced by the http warning (`source_test.py:734-736`), which is
  the only reason the prototype never showed it (SPEC 3.5, `:391-395`; spec-phase screenshot
  `e-test` reads "The address uses http").
- REL-D29 and section 5.1 (`SPEC.md:259-262`, `:607-609`) fail a target whose visible text
  contains `127.0.0.1`. So `install-04c-test`, the figure part 1 exists to produce, fails on every
  run by design. If the builder relaxes the scan instead, the install guide tells operators that
  `elasticsearch` resolves to loopback.
- Section 5.2 step 1 (`SPEC.md:632-633`) gives the CA and the server certificate a lifetime of
  one day. C2 warns whenever `days_left <= 30`: "The certificate expires in 0 days, on ..."
  (`source_test.py:889-892`). Every TLS capture would carry a warning a real cluster does not
  show, and the INSTALL table would have to explain it. The pass summary also prints the issuer's
  common name (`source_test.py:893-896`), so "Agentic SOC docs capture CA" appears in the figure.
- The TLS path itself is unproven: section 3.5 proves http only, and the fallback in 5.2
  (`:692-696`) covers "TLS fails C2", not these two outcomes.

**Required change.**

1. Give the throwaway CA and server certificate a lifetime well past the 30-day warning (for
   example 400 days; they are still deleted at the end of the run), and an issuer name that reads
   as an example, such as "Example internal CA (documentation)".
2. Decide how C1 reads and write it into REL-D4. Preferred: `take.py` adds a private,
   non-loopback /32 address on the loopback device for the run (it needs root or
   `CAP_NET_ADMIN`; the preflight says so in one sentence), the stand-in listens on that address
   at port 9200, and the shim maps only the name. C1 then reads a Compose-like address and port
   9200. If that is not available, the documented fallback is `http`, with the C1 warning kept in
   the figure and INSTALL saying to use `https` in production. Never edit the page's DOM to hide
   text.
3. Prove the chosen path end to end before any other part 1 capture work, and record the C1 and
   C2 sentences in the run report.
4. Add an acceptance line: the fresh Test step's visible text contains no loopback address and no
   certificate expiry warning, and the run report lists every check's status and summary.

---

## Major

### 2. Major: the Connect and Test figures cannot show their annotated targets in one 1440 by 900 frame

**Evidence.** Section 5.2 (`SPEC.md:666-672`) annotates the URL, the key, the CA, the index pattern
and **Test connection** in `install-04b-connect`, and the summary plus **Continue** or **Continue
with warnings** in `install-04c-test`. REL-D6 fixes desktop captures at 1440 by 900 and the checks
require exactly 2880 by 1800 without a crop (`SPEC.md:105-112`, `:619-620`). The spec-phase
screenshots show it does not fit: in `d-connect-filled` the URL is at the top, the index pattern
is cut at the bottom edge and **Test connection** is off screen; in `e-test` only four of the 21
check rows are visible and the flow's **Continue** is below the fold. The wizard scrolls inside a
pane above a sticky footer, so a selector crop of the flow panel is not a reliable way out.

**Required change.** Per target, choose one of: a taller viewport (for example 1440 by 1500 for
`install-04b-connect` and `install-04c-test`, with the size checks allowing the declared height
and the 250,000-byte cap still applied); two figures; or annotations limited to what one frame
shows, with the rest in the INSTALL table's text. The pipeline must fail a target when an
annotation's box is not wholly inside the captured area, and the INSTALL and first-run tables
must name only what the figure shows.

### 3. Major: the fresh scene is not isolated, and the environment allowlist breaks the sandbox run

**Evidence.**

- `Secrets` reads `.env` from the working directory (`backend/app/config.py:93-95`). Section 5.2
  step 3 starts the backend from `backend/` (`SPEC.md:644-650`); REL-D30 (`:264-267`) filters
  only the process environment. On a maintainer's machine with a `backend/.env`, the "fresh
  install" reads real provider keys: `install-05-setup-ai-runtime` then shows them as configured,
  and after **Launch Agentic SOC** the poller sends the stand-in's alerts to a real provider and
  spends money.
- In this sandbox Playwright's browsers live outside `HOME` and are found through
  `PLAYWRIGHT_BROWSERS_PATH`; the allowlist (`PATH`, `HOME`, `LANG`, `TZ`, scene variables) drops
  it, so `chromium.launch()` in `capture.mjs` fails.
- The Demo scene runs `run-demo.sh`, whose `npm run dev` triggers `predev`, which runs
  `npm run docs:bundle` (`webui/package.json:9`, `:13`). That bootstraps `.docs-venv` from the
  package index when it is missing (`scripts/run_docs_bundle.py:21-70`), which cannot work with
  the proxy variables removed. The preflight in 4.1 does not check the docs toolchain.
- Section 4.5 says the pipeline "writes nothing into the repository except the manifest's out
  files" (`SPEC.md:495-497`); `predev` writes `webui/public/docs`.

**Required change.** Start uvicorn with its working directory in the run's temporary folder and
`--app-dir` pointing at `backend/`, or refuse to start when `backend/.env` exists. Pass
`PLAYWRIGHT_BROWSERS_PATH` through when it is set. Preflight the pinned docs toolchain (or build
the Help Center bundle once before the scenes, outside the allowlist, then start the servers under
it). Before capturing `install-05`, assert that every provider key reads not set. Name the ignored
build outputs the run writes.

### 4. Major: the privacy scan does not see what a screenshot shows, and the run report can leak

**Evidence.** Section 5.1 (`SPEC.md:604-610`) scans `document.body.innerText` only. `innerText`
does not include input and textarea values (the URL, the pasted CA, the display name, any password
field a step reveals with its eye button), placeholders, `title`, `aria-label` or `alt`
attributes, or canvas text, all of which can be visible in a capture. The list of forbidden
strings has loopback addresses, chosen ports, the temporary folder, generated passwords and the
key, but not the repository's absolute path, the home directory, the machine's host name or the
user name, although REL-D29 promises "no local address, port, path or secret". The run report
carries failure reasons and step facts and may be written under `docs/research/`
(`SPEC.md:528-535`), and acceptance 10 attaches it to the Journal (`:1078-1080`), which the
Journal boundary in `AGENTS.md` forbids for host-specific paths and transient runtime details.
The opposite failure also exists: legitimate copy contains `localhost`
(`webui/src/soc/pages/Models.tsx:593`), so a blind scan fails targets for documented text.

**Required change.** Scan `innerText` plus every `input`, `textarea` and `select` value, the
`placeholder`, `title`, `aria-label` and `alt` attributes and SVG text. Add the repository path,
`HOME`, the host name and the operating system user to the forbidden list. Allow a documented
string only through a per-target entry in the manifest with a reason, reviewed like code. Pass
the run report through the same scanner before writing it inside the repository, and have the
Journal link to the committed report instead of pasting it.

### 5. Major: the release-status flip list misses files that tell operators to install 0.2.0

**Evidence.** Section 5.4 (`SPEC.md:736-757`) is the one list the frozen preparation flips, and its
records test only scans those files (`:759-760`, acceptance 15 at `:1097-1101`). It omits:

- `docs/operations/deployment.md:42` ("check out the accepted `v0.2.0` tag for Stable"), `:65-66`
  ("Version 0.2.0 is Stable only when ...") and `:84` ("Use `v0.2.0` only when ..."). This is a
  Help Center page.
- `docs/ENVIRONMENT.md:10-11` ("Version 0.2.0 is Stable only when the exact verified `main` commit
  has the immutable `v0.2.0` tag").
- `webui/README.md:146` (the bootstrap "to v0.2.0") and `:152` ("Version 0.2.0 is actionable only
  after ...").

After the release, `main` would still send readers of these pages to `v0.2.0`.

**Required change.** Add these rows. Build the list from a repository search rather than by hand,
and make the records test scan every tracked Markdown file except `docs/research/`, `Journal.md`,
the release history pages and the `CHANGELOG.md` sections below `[0.2.1]`, for the patterns
"check out `v0.2.0`" as current Stable, "Version 0.2.0 is Stable only when", "0.2.1 ... Testing
candidate" and "bootstrap ... to v0.2.0", with an explicit, reviewed allowlist of historical
sentences.

### 6. Major: the rollback lane is repinned too late, with the wrong contract setting and without Round 19 and 20 data

**Evidence.**

- REL-D16 (`SPEC.md:176-183`) repins to the `v0.2.0` commit only in part 2a (`:1033`), with
  `"forward_contract": false`, and tries `true` only as an optional later commit. REL may not touch
  product code (`:973-974`), so a 0.2.0 incompatibility the lane finds in part 2a cannot be fixed
  by REL and surfaces at the last step before the freeze.
- HUNT plants a stored `hunting` block, a `hunt_run` job row and `hunts` documents in
  `scripts/rollback_lane.py` (HUNT SPEC, file ownership table and section 9.1 item 64), after LOGS.
  Section 7.4 (`SPEC.md:980-993`) does not list `scripts/rollback_lane.py` as a shared file, and
  those plants would be written against the Round 14 pin and then judged against `v0.2.0`.
- `v0.2.0` already ran the lane's self-forward scenario with synthetic future data, unknown job
  kinds included (`git show v0.2.0:scripts/rollback_lane.py`, lines 43-59). It carries the forward
  contract, so `forward_contract: true` is the expected setting, and it is the one that tests the
  real Round 20 risk: a new job kind and new preference blocks in front of 0.2.0.
- The lane's plants cover Rounds 14 to 17 (`scripts/rollback_lane.py:1-60`). Nothing exercises
  Round 19's data in front of 0.2.0: the `events_routing` preferences, the case fields
  `member_count`, `routing` and `origin_role` (0.2.0 drops fields it does not know on a full save
  of a case, as the lane records for Round 15 grades at `:21-27`), or the `source_tests`
  namespace, nor Round 20's `investigator_logs` settings. Yet part 2a writes "Rolling back to 0.2.0
  after Round 20" as a known limitation.

**Required change.** Repin in part 1, in its own commit, to `57eab67601ea04d8fe21932cca55c2799530f169`
with `"forward_contract": true`, and let CI run it on the branch before the packages write their
plants. Add `scripts/rollback_lane.py` to 7.4 (LOGS and HUNT plants; REL the pin and the Round 19
plants, or name the owner). Add Round 19 plants: a case with `member_count` and `routing`, the
`events_routing` preferences and a `source_tests` document, with what N reads back after 0.2.0
rewrites them. Write the known limitation and the `DEPLOY.md` rollback line (HUNT 10.8) from what
the lane proves. A failure goes to the owning package before part 2a.

### 7. Major: the hand-off lists predate the package specs, and the pipeline cannot take what they ask for

**Evidence.**

- Section 10.1 (`SPEC.md:1177-1189`) and Q11 say the CHATUI spec is not written. It is: CHATUI
  10.4 to 10.7 hand REL four CHANGELOG lines, four known limitations, a highlight "A calmer, sharper
  chat" with "two screenshots ... one in each theme", and four release screenshots including a
  phone start screen. Two different scenes "one in each theme" cannot be expressed in the notes
  schema, where a highlight has one figure in light and dark (`build_release_notes.py:513-532`).
  REL's own `chat-page` summary (`SPEC.md:1239-1242`) promises "a quieter history" and "a composer
  that stays in reach", which CHATUI does not list among its changes.
- HUNT now hands REL a `DEPLOY.md` rollback line (HUNT 10.8) and adds eight opaque fields to the
  Elasticsearch config mapping (HUNT "The config mapping", and 10.7). That changes the bootstrap
  exception contract `AGENTS.md` describes as "three additive exceptions, one per contract", and
  REL's upgrade-notes list (D22, `SPEC.md:358`) does not mention it.
- HUNT 10.6 asks for 15 images in `docs/assets/releases/0.2.1/`; the notes reference at most
  three of them. Unreferenced images would ship in the Help Center bundle and fail REL's own
  acceptance 2.
- HEALTH section 10 names `health-light`, `health-dark`, `health-degraded-dark`,
  `health-phone-light` and `health-copy-dialog-light` (`.png`), and wants "live Demo for model
  calls" and "Demo off on the in-memory store" captures. LOGS asks for Settings, Investigator log
  access "with the comparison panel" (LOGS SPEC section 10), which "is not available in Demo"
  (LOGS-D20). The pipeline has two scenes, `fresh` and seeded `demo` (REL-D3).
- REL-D19 says REL keeps the packages' stems in WebP, but section 10.3 uses other stems
  (`health-page`, `daily-event-review`).

**Required change.** In part 2a, rebuild 10.1 from each package's final `HANDOFF-REL.md`, not from
this draft. For every requested image, decide its home: a notes figure in
`docs/assets/releases/0.2.1/`, a Help Center figure in `docs/assets/screenshots/` referenced by the
package's page, or research only. Name notes figures by highlight id and keep a package's stem for
its Help Center figures. Take the Degraded Health capture in the fresh scene after launch; add a
`demo-live` scene or drop the live captures explicitly; take the LOGS comparison panel in the fresh
scene or drop it. Agree one chat highlight with CHATUI (one id, one title, one light and dark pair
of a settled answer; the start screen as a Help Center figure); CHATUI's critique point 17 already
asks CHATUI to adopt REL's id. Add HUNT's mapping change to `docs/operations/upgrades.md`,
`COMPATIBILITY.md` and the `AGENTS.md` bootstrap-exception sentences. Delete Q11.

### 8. Major: the consistency tests would fail in CI or miss the regressions they are for

**Evidence.**

- Acceptance 1 (`SPEC.md:1052-1053`) checks every step "exists in `capture.mjs`" through
  `capture.mjs --list-steps` (`:587-588`), which needs Node and imports Playwright. The test runs in
  the backend lane (REL-D22), which sets up Python only (`.github/workflows/ci.yml:40-61`).
- Acceptance 2 (`:1054-1056`) requires every image referenced by a Help Center page or a notes
  file to be a manifest target. `docs/assets/architecture/*.svg` are referenced by Help Center
  pages, and the 0.2.0 images are referenced by `docs/releases/notes/0.2.0.json` and by the
  generated `docs/releases/whats-new.md`; neither is a target, and REL-D8 forbids retaking the
  second. The generated outputs also reference every 0.2.1 notes image, so `used_by` must name them.
- Acceptance 5 (`:1062-1066`) applies to "every Markdown image reference". The README badges
  (`README.md:9-11`, alt texts `CI`, `Version 0.2.1`, `License: Apache-2.0`) fail the 40-character
  rule, while the README's gallery uses HTML `<img alt>` (`README.md:178-214`) and is not checked.
- Acceptance 11 (`:1084-1086`) expects four updates in part 1; there are three until part 2a adds
  the Round 20 update.
- Nothing checks the INSTALL figure numbers after the renumbering to 1 to 17 (D11, `:347`), the
  edit most likely to leave a wrong "Figure N".

**Required change.** Declare the step names statically (a JSON list beside `capture.mjs`, or a
parse of its step table) so the backend lane needs neither Node nor Playwright. Scope acceptance 2
to `docs/assets/screenshots/**` and `docs/assets/releases/0.2.1/**`, count the generated notes
outputs as references, and list the 0.2.0 assets as frozen. Scope acceptance 5 to manifest images
across Markdown, HTML `img` and notes alt texts. Add a figure-numbering test (captions consecutive
from 1; every "Figure N" and "figures N to M" resolves). Split acceptance 11 by part.

### 9. Major: the release browser acceptance cannot run as specified, and its badge would not read Stable

**Evidence.** REL-D27 and 5.5 step 9 (`SPEC.md:242-251`, `:792-797`) run "the complete matrix" of
`docs/development/testing.md:129-246` on a Stable-stamped build served by `vite preview`. That
matrix includes the Release update area and updater fault injection against a reference
PostgreSQL Compose deployment, which this sandbox cannot run (images are blocked, `AGENTS.md`
6a), and asks for "the supported same-origin proxy" (`testing.md:131-133`). Step 9 stamps only the
Console build; the release badge reconciles the Console's stamp with the backend's build-info and
falls back to Testing on any mismatch (`AGENTS.md` section 8, release identity), so the receipt
would read `v0.2.1 · Testing`. The harness is "committed" but not described, and part 2b's budget
is "about 1 person-day" for two complete runs plus the promotion (`:1038-1042`).

**Required change.** Add a disposition table to the receipt format: each matrix row is run in the
sandbox, deferred to the maintainer under M5 on the reference Compose host, or not applicable, and
the receipt never says "complete" for a partial run. Stamp the backend and the Console with the
same channel, SHA and date, and assert the badge reads `v0.2.1 · Stable` before starting. Specify
the harness (the route walk per theme and width, axe with 0 serious or critical, console and
failed-request capture, the focused What's new check) and its file name. Budget a day per run
plus fixes.

### 10. Major: the release summary promises two defaults that are off

**Evidence.** The release summary (`SPEC.md:1231-1233`) reads "let the AI read every source,
review yesterday's events at 06:00". LOGS keeps investigator log access off by default ("off by
default", LOGS SPEC section 10 CHANGELOG lines), OpenSearch and Wazuh are not read at all
(`COMPATIBILITY.md:62-69`), and the daily review is off until an operator turns it on (HUNT 10.5).
The release summary is the headline of the release record and of the update dialog, the first
words a Stable operator reads. Highlight 7's title "Let investigations read all your log sources"
(`SPEC.md:1272-1273`) has the same "all".

**Required change.** Reword, for example: "Event logs beside alerts and a Logs explorer,
investigations that can read your log sources, an opt-in daily event review, a rebuilt chat page
and a Health page in Settings." (173 characters.) Retitle highlight 7 "Let investigations read your
log sources". Recheck every highlight against the merged behaviour in part 2a.

---

## Minor

### 11. Minor: the Round 18 date is a day late in UTC, and the rule is not stated

**Evidence.** REL-D10 (`SPEC.md:134-137`) dates Round 18 2026-12-10. Its merge `b35d7587` was
committed at 2026-12-10T02:31:59+05:30, which is 2026-12-09T21:01Z; the CHANGELOG placeholder
(`CHANGELOG.md:1195`) and `AGENTS.md` ("2026-12-08 to 09") also say the 9th. Rounds 17
(`d1533adc`, 05:23Z on the 3rd) and 19 (`92ace0fe`, 09:51Z on the 14th) agree in both zones.

**Required change.** State the rule (the UTC day of the merge commit into `Testing`, matching the
Journal's times) and date Round 18 2026-12-09; record the three merge SHAs beside the dates.

### 12. Minor: `open` is an object, and the Health highlight's Open lands on General

**Evidence.** A highlight's `open` is `{"page": ...}` and nothing else
(`build_release_notes.py:500-505`; `docs/releases/notes/0.2.1.json`); the table in 4.10
(`SPEC.md:546-554`) shows bare strings. For `health-page`, `open` is `settings`, and Settings opens
on General when the address has no section (`webui/src/soc/pages/Settings.tsx:344`), so **Open**
lands one group away from Health.

**Required change.** Write the object form. For `health-page`, leave `open` out and keep `help`,
unless HEALTH adds a Console page id for Health to the console map; say which in 10.3.

### 13. Minor: `hunting-in-chat` requires a grant the chat tools may not need

**Evidence.** Section 4.10 (`SPEC.md:553`) sets `requires: hunts:run`. HUNT-D14 gives `hunt_reports`
`hunts:read`; the `hunt` starter family needs `sources:read`
(`backend/app/engine/chat_starters.py:164-191`, cited in the HUNT spec); the analysis tools follow
chat's log tools. A wrong grant hides the highlight from analysts who can hunt in chat, or shows it
to people who cannot.

**Required change.** Take `requires` from the grants HUNT's tool registry gives `hunt_analyze` and
`run_hunt`, and add a `decide.test.ts` case for a viewer without it.

### 14. Minor: M2 is missing, but acceptance 15 requires M1 to M7

**Evidence.** Section 5.7 lists M1 and M3 to M7 (`SPEC.md:856-870`); acceptance 15 requires "the
maintainer actions M1 to M7 in the order of section 5.7" (`:1100-1101`).

**Required change.** Keep the numbering and list M2 as "Not required for 0.2.1: the packages are
Public since 0.2.0"; test the list as written.

### 15. Minor: the amber annotations are below 3:1 on the light theme

**Evidence.** Section 5.1 (`SPEC.md:612-615`) draws a 3 px outline in about `rgb(235, 155, 20)`.
Against white that is about 2.3:1, under the 3:1 that WCAG 1.4.11 and the UI standard's contrast
gate ask of graphics that carry meaning, and light is the default theme of the figures (REL-D6).
Readers match the numbers to the INSTALL tables, so the outline is information, not decoration.

**Required change.** Draw a two-tone outline (a 1 px dark ink line inside the amber ring) or use an
amber measured at least 3:1 against the light page background; keep the number disc's text at
4.5:1; say "numbered callouts" in the alt text.

### 16. Minor: the What's new figures will be too small to read (a product designer's view)

**Evidence.** Every notes figure is a full 1440 by 900 page at scale 2 (REL-D6). The What's new
dialog and the README gallery show figures at a fraction of that width, so the new feature is a
small patch of a busy frame and its text is a few pixels high. For the chat highlight in
particular, a whole-shell capture of "a finished answer with a table" (`SPEC.md:1241-1242`) looks
much like the old page in a thumbnail and undersells the rebuild the operator called important.

**Required change.** For featured notes figures, capture a focused selector crop at a fixed 16:10
box, identical in both themes, and keep full pages for the Help Center walkthroughs. Examples: the
chat answer column showing what CHATUI made distinctive (the centred column, the process line, a
chart on the dashboard panel); the Health verdict band with its first groups; the read list on the
AI investigation tab. Record the boxes in the manifest, and reject a crop whose body text would
render below about 11 px at the dialog's figure width.

### 17. Minor: the captured wizard shows two primary actions (report it; do not fix it)

**Evidence.** In the spec-phase screenshots `e-test` and `h-review`, the wizard's footer keeps a
filled **Skip for now** while the stepped flow shows its own filled **Save source** (or
**Continue**). The figures will teach a screen with two competing primary actions, and a reader
following INSTALL may skip the source by mistake.

**Required change.** REL reports it to the orchestrator for the Sources owner before the part 1
captures, then documents whatever ships. REL changes no product code.

### 18. Minor: part 1 retakes Demo images that part 2a retakes again

**Evidence.** Rows S8, S9, S11, S12 and S14 to S16 (`SPEC.md:322-330`) are retaken in part 1 and
again in part 2a, with their alt texts rewritten twice, though nothing ships in between.

**Required change.** Part 1 commits the fresh-scene figures and the images whose text part 1
rewrites (the Help Center image for D13); Demo retakes in part 1 go to the scratchpad for sharing
with the operator only; part 2a commits them once.

### 19. Minor: no rule for conflicts in generated files

**Evidence.** Part 1 regenerates the notes outputs and the knowledge corpus while the four packages
regenerate the same files on their branches (REL-D28, `SPEC.md:253-257`).

**Required change.** State that a conflict in a generated file is resolved by taking either side
and regenerating on the merged tree, never by merging by hand, and that each `--check` gate runs
again after every merge.

### 20. Minor: importing the shim in a test patches name resolution for the whole test run

**Evidence.** The shim replaces `socket.getaddrinfo` at import whenever its variable is set
(`prototype/hosts_shim/sitecustomize.py:28-31`). Acceptance 8 imports it inside the backend suite.

**Required change.** Give the shim `install()` and `uninstall()`; patch at import only when loaded
as `sitecustomize`; restore and assert the original function in the test's teardown.

### 21. Minor: the British spelling list would be copied into Python

**Evidence.** Acceptance 19 and section 6 (`SPEC.md:922-925`, `:1107-1108`) run "the same British
spelling list" over the notes in a Python test, because the Console guard's file list
(`webui/src/soc/__tests__/uix-files.ts:65`) covers `notes.ts` and not the data.

**Required change.** Extend the existing guard to read the generated notes JSON, and widen 7.3's
exception to that test file, so there is one list.

### 22. Minor: the fresh scene's steps depend on each other, but nothing records how

**Evidence.** Section 4.8 says a failed step's scene "continues with the next target whose step
does not depend on it" (`SPEC.md:516`) and `--only` takes one target (`:526`), but neither the
manifest nor `capture.mjs` declares dependencies, and every fresh capture depends on the ones
before it.

**Required change.** Declare each step's predecessor in `capture.mjs`; `--only` replays earlier
steps without capturing them; the report marks dependants of a failed step as skipped, not failed.

### 23. Minor: "real output" transcripts and text written before the final run

**Evidence.** D10, D14 and D15 (`SPEC.md:346`, `:350-351`) paste "real 0.2.1 output" shown against
the documented `127.0.0.1:8088` while the pipeline's backend runs on a chosen port, with a
`commit_sha` of a branch commit that the squash merge leaves unreachable. The finished stand-in
also adds `all-logs-alerts-*` indices (5.2 step 2, `:636-637`) where the prototype read `logs-*`,
so the role suggestion and the C14 sentence recorded in 3.5 will change.

**Required change.** Introduce the transcripts as the pipeline backend's output shown with the
documented address, and say the commit value differs per build. Write the Choose data and Test
prose from the final run's facts, not from section 3.5.
