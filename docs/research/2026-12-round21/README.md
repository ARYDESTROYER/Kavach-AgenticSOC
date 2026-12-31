# Round 21 research

Research, planning and build records for Round 21, the work that becomes Agentic SOC 0.2.2 on
documentation line 0.2. The seven research notes and the plan were written read only against
`origin/Testing` at `dfbcd6bf` (0.2.1 re-dated) and the seeded Demo of that tree; the
specifications, critiques, sign-off, as-built notes, merge records and measurement scripts were
written as the round proceeded on `claude/round21`. This folder sits outside the Help Center
(`exclude_docs`), so nothing here is served to an operator.

## The user's asks

1. Choose runbooks better: three or four approaches and a setting to switch between them.
2. Fix trial runbooks missing from Start runbook.
3. Research only: let people's overrides of the chosen runbook feed a feedback loop.
4. Standardise the interface, add log sources and their marks, and calm the loading states.
5. Screenshot guides where Add a source says where to find a key.
6. A guided tour.
7. Review a fork's `Testing` branch for ideas.
8. The highest quality, with research, a plan and reviewed parts.

## Research notes and the plan

| Note | Ask | What it covers |
|---|---|---|
| [PLAN.md](PLAN.md) | all | The completeness critique of the seven notes, the decisions taken (D1 to D20), the questions for the user, and the round plan: packages, file ownership, order, the entry chunk ledger, the gates and the records (5.11). |
| [RBSEL.md](RBSEL.md) | 1 | How the agent chooses a runbook today, why it often falls back, three other methods (weighted score, similar description, AI picks from a shortlist) and the setting that switches between them, with an offline prototype over the Demo's 80 cases. |
| [TRBUG.md](TRBUG.md) | 2 | The reproduction and root cause of trial runbooks missing from Start runbook, and the fix options. |
| [RBOVR.md](RBOVR.md) | 3 | Learning from people who replace or abandon the chosen runbook: what to record, the feedback loop risks and a phased plan. Research only. |
| [UIX.md](UIX.md) | 4 | A visual walk for inconsistencies, a loading language (L1 to L12), more log sources and the policy for their marks. |
| [KEYGUIDE.md](KEYGUIDE.md) | 5 | Where each key is found today, schematic step frames generated from guide data, Console crops and vendor links, with a prototype. |
| [TOUR.md](TOUR.md) | 6 | An in-app guided tour: anchors on each page, the step card, accessibility, the phone sheet and the entry chunk cost. |
| [EXT.md](EXT.md) | 7 | A review of the fork's `Testing` branch: fixes to take (A1 to A6), ideas for the roadmap, and what to ignore. |

## Sign-off, merges and integration

| Note | What it records |
|---|---|
| [SIGNOFF.md](SIGNOFF.md) | The orchestrator's sign-off: the defaults in force for the four user questions, the cross-package decisions S1 to S20 and every later ruling (W1 to W24 after the waves, I1 to I105 during integration, I93 closing the follow-up rulings, I94 to I96 ruling on what its checks found, I97 to I99 on what theirs found, I100 and I101 on what the I97 to I99 checks found, I102 and I103 on what the I100 and I101 checks found, and I104 and I105 on the user's answer to the G1 question). Where a spec and this note differ, this note wins. |
| [ENTRY-LEDGER.md](ENTRY-LEDGER.md) | The entry chunk measured at the start of the round, stamped and unstamped, each package's allowance, and one row for every merge that measured it. |
| [WAVE1.md](WAVE1.md) | The wave 1 merge (FIX, RBT, RBS part 1, KGD part 1, SRC part 1, UIL): order, conflicts and their resolutions, the seam fixes, the gates on the merged head, the entry chunk and the open items. |
| [WAVE2.md](WAVE2.md) | The wave 2 merge (SRC part 2, KGD part 2, UIG1, UIG2, RBS parts 2 to 4, TOUR part 1), with the same sections. |
| [WAVE3.md](WAVE3.md) | The wave 3 merge (the RBS gate step on the second holdout, the wave 3 leftovers, TOUR part 2), with the same sections. |
| [W3FIX.md](W3FIX.md) | The eight wave 3 leftovers (W8, W14, W16) built on `r21/w3fix`, each with a test that fails on the base tree. |
| [INT.md](INT.md) | The integration: the review of the wave 3 tree through eight lenses, the fix tracks and their verifiers, every later ruling's tracks (I11 to I13, I17 to I28, I30 to I37, I41 to I44, I46 to I54 in section 18, I56 to I69 in section 19, I71 to I77 in section 20, I79 to I85 in section 21) with their verifiers' verdicts, the last batch of rulings (I87 to I103, with I89 to I91, I94, I95, I97, I98, I100 and I102 and their verifiers, in section 22), the user's answer to the G1 question (I104 and I105, with their verifiers and fixers, in section 23), the merges (the Testing merge among them), the gates and lanes on each merged head, the browser rechecks and what each step left open. |

## Package folders

Each package has its specification (`SPEC.md`), the independent critique it answers
(`CRITIQUE.md`) and its as-built note (`AS-BUILT.md`), which also holds the review findings, the
fix rounds and the hand-offs. Scripts are run by hand against a seeded Demo or a build; none is
shipped or run by CI.

| Folder | Package | Other files |
|---|---|---|
| [FIX/](FIX/) | The fork review's defects and two small ideas (EXT A1 to A6, B3, B8), plus the integration's ingest fixes and the flake rulings I24 to I26, I35 to I37, I43 and I44 in later sections of its note; section 10 the CI timing fixes of 26 December, section 11 the Escape races (I52), section 12 the clock sweep and the copied verifier problems (I46, I54), section 13 the backend timing (I66 to I69: the UDP self check, the realtime cancellation, the short limits under a pause and the session heap freeze), section 14 the Console test order and waits (I57, I58), section 15 the read claims, Path D, README stage 5 and the C21 load proof (I59 to I62), section 16 the KV store registries that let a dropped KV go (I73), section 17 the health pages, the read-claim guard, the `SECURITY.md` provider count and the OpenSearch and Wazuh manifest descriptions (I74 to I77) and section 18 the state store pages' in-memory cases, the read-claim guard's narrowed denials and its written limits, the enrichment provider counts, the usage guide's router count and the `SECURITY.md` diagram (I81 to I84), with two more of the guard's limits and the deployment guide's provider count (I90, I91). | none |
| [RBT/](RBT/) | Trial runbooks in Start runbook (TRBUG). | `HANDOFF-part2.md`, the backend part's hand-off to the Console part |
| [UIL/](UIL/) | One loading language for the Console (UIX L1 to L12). | `HANDOFF-partA.md`, the primitives' hand-off to the page sweep; `MEASURE.md`, the measurements; `measure-loading.mjs`, the loading measurement script |
| [RBS/](RBS/) | Runbook selection methods and the setting (RBSEL), in four parts, then the second holdout's gate and the selection performance work (I13, I21 to I23), then G1 counted against Rules on the user's answer, a rule set after the second holdout was read, with Weighted score and AI picks joining the methods that can be chosen (I104, section 45). | `HOLDOUT-BRIEF.md`, the whole input of the agents that wrote the two holdouts; `STEP-1.md` to `STEP-4.md`, pointers to each part's hand-off in the as-built note |
| [KGD/](KGD/) | Key guides: where to find each key (KEYGUIDE), with the picture regions named after their guides in section 17 (V-CON-2, I54). | `check-guides.mjs`, the guides' visibility check in a running seeded Demo |
| [SRC/](SRC/) | Vendor presets, receiver changes, category marks and Browse connectors, then the severity rulings (I1, I11, I12, I17 to I20) and the source page rulings (I30 to I34), the Sources list rulings (I41, I42), the source revision rulings for demoted and removed sources (I47 to I51) and Make primary during a row's save with the tuner, settings and wizard revisions (I56, I63 to I65), then Make primary waiting for a save of the primary source in flight and a bulk action waiting right before each save (I72), then the Sources list holding the rows each action saves and Make primary no longer offered on a receiver whose connector lists its ingest modes (I79, I80), then those two kept as built and the setup wizard's Make primary disabled on every row while one runs (I87 to I89), then held by the wizard, so a Data sources step left and opened again while a save runs still waits (I94, which settles NP-SRC-P10-V1-1; a wizard closed or finished while a save runs, NP-SRC-P11-V1-1, is settled by I97 in `INT.md` section 22.11, whose Close, Apply changes and Launch Agentic SOC wait for the save, and the completion notice's Try again, which still finished the wizard during a save, NP-SRC-P12-V1-1, is settled by I100 in section 22.13, whose finish and exit return at once while a Make primary saves; a Make primary started while Try again's completion is in flight, which still let the wizard finish during that save, NP-SRC-P13-V1-1, is settled by I102 in section 22.15, whose Make primary waits while the wizard changes step, completes setup or closes). | `HANDOFF-SRC-part2.md`, a pointer to part 1's hand-off; `build-mark-sheet.mjs`, which writes `mark-sheet.html`, every source and category mark at two sizes on light and dark panels |
| [UIG1/](UIG1/) | One grammar for facts and states, and the Case Manager queue signal. | `capture-facts.mjs`, the before and after captures; `merge-followup-guard.patch`, the guard change applied at the wave 2 merge |
| [UIG2/](UIG2/) | Panels, headers, phone layout, time and zone. | `measure-uig2.mjs`, the acceptance readings; `merge-followup-investigate-facts.patch`, the Entity investigation conversion applied once UIG1 merged |
| [TOUR/](TOUR/) | Guided tours, in two parts. | `MEASURE.md`, the browser pass; `measure-tours.mjs`, its script |

## Images

Screenshots were taken in the seeded Demo and are not kept in the repository, apart from six
curated ones under `img/`, each a PNG under 300 KB:

| Image | Shows | Note |
|---|---|---|
| [trbug-search-trial-title.png](img/trbug-search-trial-title.png) | Start a runbook finding nothing for a runbook in trial | TRBUG |
| [rbsel-match-preview-data-exfiltration.png](img/rbsel-match-preview-data-exfiltration.png) | The Data exfiltration runbook matching none of the Demo's 80 cases | RBSEL |
| [rbsel-mockup-compare-methods.png](img/rbsel-mockup-compare-methods.png) | A mockup of the runbook selection setting, drawn before it was built | RBSEL |
| [keyguide-schematic-prototype-light.png](img/keyguide-schematic-prototype-light.png) | Prototype schematic frames for an Elasticsearch key, light theme | KEYGUIDE |
| [tour-mock-queue-step-light.png](img/tour-mock-queue-step-light.png) | A mock tour step anchored to the Case Manager scopes | TOUR |
| [uix-source-marks-sheet.png](img/uix-source-marks-sheet.png) | The source marks the Console shipped before Round 21, by source type | UIX |

The research notes' own scripts and prototypes stayed outside the repository; the notes describe
what they did and what they found.
