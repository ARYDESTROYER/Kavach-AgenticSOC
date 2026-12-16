# REL as built

What the release package built, part by part, and where it differs from `SPEC.md`. Part 1 was
built on branch `r20/rel` from `d69119f8`, in five commits, before the four feature packages
merge. Parts 2a and 2b add their sections below.

## Part 1: the rollback lane, the wizard fix, the pipeline and the stale fixes

### Commits

| Commit | What it holds |
| --- | --- |
| The lane | `scripts/rollback_previous_release.json` pins `v0.2.0` (`57eab676`) with `"forward_contract": true`; `scripts/rollback_lane.py` plants the Round 19 data and checks it; `scripts/test_rollback_lane.py` (49 tests) |
| The wizard | One filled primary action per setup step, with a Vitest that fails without the fix |
| The pipeline | `scripts/screenshots/` (seven files), `backend/tests/test_round20_rel_screenshots.py`, and the copy guard's reading of the release notes |
| The images | 18 retaken images (14 install figures, `sign-in-code-step`, `help-center` and the `sign-in-code` pair), the four retired source editor images removed, the run report, and the Round 16 records test reading each image's size from the manifest |
| The docs | D1 to D18 (the part 1 rows), the SSO known limitation, the screenshots page, the nav line and `exclude_docs`, the three update dates with the regenerated notes outputs and knowledge corpus, and the alt texts |

The spec planned three commits (lane, pipeline, docs and images); the wizard fix (a decision of
the orchestrator) and a separate images commit make five, each small enough to review alone.

### The rollback lane (REL-D16)

The lane now plants, beside the Round 16 to 18 data: an Event activity case that counts 1,250
members and keeps 5, with its event times, `origin_role` `event` and a routing record; changed
`events_routing` choices (`mode` `volume`, `asset_cooldown_hours` 48); and one stored Test
connection report in the `source_tests` namespace. Each phase checks them, and the docstring
records what the pinned release reads:

- `v0.2.0` keeps everything the Round 16 to 18 plants check: the review grade's marker, the risk
  inputs, the ledger rates, the lockout counter, the What's new marker and the 9,000-character
  guidance limit, and it preserves synthetic future data.
- `v0.2.0` defines none of the Round 19 case fields, so its full save of the Event activity case
  drops them: back on 0.2.1 `member_count` reads the retained list (5, not 1,250), and the origin
  role and the routing record read "not recorded". The forwarding explainer still answers.
- `v0.2.0` keeps unknown preference keys, so the `events_routing` choices survive its preferences
  rewrite; the `source_tests` namespace is unknown to it and reads back unchanged.

Both scenarios passed locally against a PostgreSQL 16 server: `pinned` (N-1 is `v0.2.0`) and
`self-forward` (N-1 is the branch itself, where every Round 19 field survives). The lane was not
pushed; the Round 20 pull request's CI runs it.

### The wizard fix (decision on REL-D35)

The spec had REL report the two filled primary actions to the Sources owner. The orchestrator
moved the fix into REL part 1, since REL captures those figures. In `Wizard.tsx` the footer's
forward button is outlined while the data sources stage shows a source flow of its own (the Add a
source flow is open, or connectors exist and no source is saved yet), and the stage's header
**Add source** button is outlined. Every stage now shows exactly one filled, enabled primary
action. `Wizard.one-primary.round20.test.tsx` counts them on each stage; three of its four tests
fail without the fix. The existing wizard and sources tests pass. The wizard is in the entry
chunk: built stamped as CI builds it, the entry reads 316,709 B, 87 B over Round 19's 316,622 B
and inside the 318,986 B budget, and the first-paint test passes 33 of 33 on that build.

### The pipeline

Built from the revised prototype, as section 5 and REL-D29 to REL-D34 describe:

- **Two scenes.** Fresh: an empty install with sign-in on, a backend run from an empty working
  folder under uvicorn's asyncio loop, the hosts shim loaded by that backend only, and the TLS
  stand-in serving the Demo's ECS records as `all-logs-events-*` and `all-logs-alerts-*` with the
  documented read-only identity. Demo: `run-demo.sh` with `DEMO_MODE=seeded`.
- **The TLS path, proved first.** The first Test connection of the fresh scene passed C1 and C2,
  with no warning on either: C1 reads `'elasticsearch' resolves to 172.18.0.4; port 9200.`, and C2
  reads `TLS TLSv1.3, certificate for 'elasticsearch' issued by 'Example internal CA
  (documentation)'`. The whole run reads `Works, with 3 warnings`: 14 passed, 3 warnings, 1 not
  permitted (C5, the cluster version a read-only key cannot see) and 3 info.
- **Checks before writing.** The privacy scan (word-bounded, so `Square-root scale` needs an
  explicit `allow` entry for the user name it contains), the callout fit check, the featured crop
  text size, the size and luminance checks, the WebP quality ladder under 250,000 bytes and the
  atomic replace. `--check-only` checks the manifest, the steps and every reference.
- **Processes.** Each child gets the environment allowlist and its own process group, and is
  stopped and confirmed gone on every exit path; `backend/.env` refuses the run.

The final run took 493 seconds: 32 written, 11 unchanged, none failed or skipped. The 18
fresh-scene and Help Center images are committed (1.44 MB in all). The 25 Demo retakes are kept
in the scratchpad for the operator (REL-D33) and are not committed.

### Deviations from the spec

- **One browser context per scene**, not per target: the fresh scene is one continuous install,
  so a context per target would repeat the walk for each image. The Demo scene also reuses one
  signed-in context and sets the theme through the personal preferences before each target.
- **Callout keys live in `steps.json`.** Each step declares the keys its callouts may name, and
  `take.py` refuses a target whose callout names an undeclared key, so the manifest is checked
  without running a browser.
- **Featured What's new crops are not set yet.** The Demo notes pairs have `crop: null`; part 2a
  sets each crop (REL-D32) when it retakes the Round 20 notes images.
- **`install-01` is taller** (1200 CSS pixels) so its five callouts fit; the Round 16 records
  test now reads each image's expected size from the manifest instead of assuming 1800 pixels.
- **The sign-in pages capture with animations disabled** but keep the caret, so the Enter your
  code figures show the caret in the fourth box.

### Docs (part 1 rows)

- INSTALL.md stage 2 walks the Add a source flow with six figures (6 to 11) and a table per
  figure; the pasted-PEM and index-pattern notes are gone, later figures are renumbered (12 to
  17), **Add source** reads **Save source** where the flow saves, and the health answers are 0.2.1
  output shown at the documented address (D10). The same output replaces the README's (D14) and
  the getting started install page's (D15) samples.
- First-run gains the Connect, Test and Choose data figures and the one-primary-action sentence.
- The README and its Supported sources table say OpenSearch and the Wazuh indexer can be saved but
  are not read yet; the README's screenshot note no longer lists the Help Center as 0.2.0 (D13).
- `docs/reference/compatibility.md` reads 0.2.1 (D17); `docs/releases/0.2.md` names what 0.2.1
  adds (D18); known limitations gain **Single sign-on behind a TLS ingress**, which the install
  guide links.
- `docs/development/screenshots.md` (REL-D21) is in the nav under Develop and extend and is
  linked from the testing page; `exclude_docs` keeps the two figures only INSTALL.md uses out of
  the Help Center build.
- The three 0.2.1 updates are dated 3, 9 and 14 December 2026 (REL-D10), and the notes outputs
  and the knowledge corpus (1,315 chunks) are regenerated.

### Gates (part 1)

All pass on the branch: `check_docs.py` (92 pages), `build_release_notes.py --check`,
`build_app_knowledge.py --check`, `npm run docs:bundle` then `npm run docs:check`, `tsc --noEmit`,
`npm run lint`, `check_version.py`, the ruff fatal set, the lane's unit tests (49), the new
pipeline test (102), the copy guard and the wizard tests (9 files, 85 tests). The backend records,
release and docs tests read 1,002 passed and 1 failed: `test_docs_round13_records.py::
test_the_start_here_records_name_the_newest_round` fails at the base commit too, because the
Round 20 research folder exists while HANDOFF still names Round 19; part 2a's HANDOFF update
fixes it.

### Seen while capturing (for their owners)

- The Help Center's stylesheet asks for Space Mono and Unbounded, which the bundle does not ship
  (`font: false`), so the Help Center renders in the fallback fonts in every capture.
- The setup wizard's Data sources copy says "normalizes", an American spelling in product copy.
- `docs/index.md` keeps one sentence with two em dashes, which the Help Center capture shows.
- The Demo's Case Manager capture opens a Needs human review case, not a true positive; part 2a
  chooses the case when it retakes that figure.
