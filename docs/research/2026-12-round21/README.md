# Round 21 research

Research and planning for Round 21, the work that becomes Agentic SOC 0.2.2 on documentation
line 0.2. Every note was written read only against `origin/Testing` at `dfbcd6bf` (0.2.1
re-dated) and the seeded Demo of that tree. The package specifications, their critiques, the
as-built notes and the measurement scripts join this folder as the round proceeds.

## The user's asks

1. Choose runbooks better: three or four approaches and a setting to switch between them.
2. Fix trial runbooks missing from Start runbook.
3. Research only: let people's overrides of the chosen runbook feed a feedback loop.
4. Standardise the interface, add log sources and their marks, and calm the loading states.
5. Screenshot guides where Add a source says where to find a key.
6. A guided tour.
7. Review a fork's `Testing` branch for ideas.
8. The highest quality, with research, a plan and reviewed parts.

## Notes

| Note | Ask | What it covers |
|---|---|---|
| [PLAN.md](PLAN.md) | all | The completeness critique of the seven notes, the decisions taken, the questions for the user, and the round plan: packages, file ownership, order, the entry chunk ledger, the gates and the records. |
| [RBSEL.md](RBSEL.md) | 1 | How the agent chooses a runbook today, why it often falls back, three better methods (weighted score, similar description, AI picks from a shortlist) and the setting that switches between them, with an offline prototype over the Demo's 80 cases. |
| [TRBUG.md](TRBUG.md) | 2 | The reproduction and root cause of trial runbooks missing from Start runbook, and the fix options. |
| [RBOVR.md](RBOVR.md) | 3 | Learning from people who replace or abandon the chosen runbook: what to record, the feedback loop risks and a phased plan. Research only. |
| [UIX.md](UIX.md) | 4 | A visual walk for inconsistencies, a loading language (L1 to L12), more log sources and the policy for their marks. |
| [KEYGUIDE.md](KEYGUIDE.md) | 5 | Where each key is found today, schematic step frames generated from guide data, Console crops and vendor links, with a prototype. |
| [TOUR.md](TOUR.md) | 6 | An in-app guided tour: anchors on each page, the step card, accessibility, the phone sheet and the entry chunk cost. |
| [EXT.md](EXT.md) | 7 | A review of the fork's `Testing` branch: fixes to take (A1 to A5), ideas for the roadmap, and what to ignore. |
| [ENTRY-LEDGER.md](ENTRY-LEDGER.md) | 8 | The entry chunk measured at the start of the round, stamped and unstamped, with each package's allowance. |
| [WAVE1.md](WAVE1.md) | 8 | The wave 1 merge: order, conflicts and how each was resolved, the seam fixes, the gates on the merged head, the entry chunk and the open items. |

## Images

Screenshots were taken in the seeded Demo and are not kept in the repository, apart from six
curated ones under `img/`, each a PNG under 300 KB:

| Image | Shows | Note |
|---|---|---|
| [trbug-search-trial-title.png](img/trbug-search-trial-title.png) | Start a runbook finding nothing for a runbook in trial | TRBUG |
| [rbsel-match-preview-data-exfiltration.png](img/rbsel-match-preview-data-exfiltration.png) | The Data exfiltration runbook matching none of the Demo's 80 cases | RBSEL |
| [rbsel-mockup-compare-methods.png](img/rbsel-mockup-compare-methods.png) | A mockup of the runbook selection setting, not built | RBSEL |
| [keyguide-schematic-prototype-light.png](img/keyguide-schematic-prototype-light.png) | Prototype schematic frames for an Elasticsearch key, light theme | KEYGUIDE |
| [tour-mock-queue-step-light.png](img/tour-mock-queue-step-light.png) | A mock tour step anchored to the Case Manager scopes | TOUR |
| [uix-source-marks-sheet.png](img/uix-source-marks-sheet.png) | The source marks the Console ships today, by source type | UIX |

Research scripts and prototypes stayed outside the repository; the notes describe what they
did and what they found.
