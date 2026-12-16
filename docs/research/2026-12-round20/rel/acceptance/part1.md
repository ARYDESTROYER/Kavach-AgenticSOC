# REL part 1 acceptance

Receipts for part 1 on branch `r20/rel`. `screenshots-run.json` beside this note is the run
report of the screenshot pipeline run that produced the committed images, written by
`scripts/screenshots/take.py --report` after the privacy scan scrubbed it.

## The screenshot run

| Reading | Value |
| --- | --- |
| Targets | 43 (27 under `docs/assets/screenshots/`, 16 under `docs/assets/releases/0.2.1/`) |
| Steps | 34 (15 fresh, 19 Demo), every one done |
| Result | 33 written, 10 unchanged, 0 failed, 0 skipped, in 506 seconds (the fixer pass's run) |
| Committed | 18 images: 14 install figures, `sign-in-code-step`, `help-center` and the `sign-in-code` light and dark pair |
| Removed | `install-04-setup-sources`, `install-04b-source-index-pattern`, `install-04c-source-save`, `install-04d-source-saved` |
| Kept out | The 25 Demo retakes, shared from the scratchpad (REL-D33); the report still lists them as written |

Every target passed the privacy scan and the canvas rule before its file was written, and every
committed image was then read by eye against the alt text of each page that uses it. No target
needs an `allow` entry: a common account name is matched only in a path or an account, so the
hero pair's `Square-root scale` is no longer a hit.

## The fresh scene facts

| Fact | Reading |
| --- | --- |
| C1 URL | Pass: `'elasticsearch' resolves to 172.18.0.4; port 9200.` |
| C2 Reach and TLS | Pass: TLS 1.3, certificate for `elasticsearch` issued by `Example internal CA (documentation)` |
| C3 Identity | Pass: the API key `agentic-soc-read` |
| C4 Privileges | Pass: read only |
| C5 Cluster and version | Not permitted: the version is not visible to a read-only key |
| C6 Index resolution | Pass: `'all-logs-*'` matches 21 open indices; 487 events in the last 24 hours |
| Summary | Works, with 3 warnings: 14 passed, 3 warnings, 1 not permitted, 3 info |
| Choose data | Events suggested, because 0% of documents are `event.kind: alert` |
| AI runtime | No provider key configured; the review stage reads No usable provider |
| Health | 0.2.1, `release_channel` `testing`, in-memory state store, `provenance_complete` true |

## The rollback lane

Run locally against a PostgreSQL 16 server (first by the builder, again after the fixer pass),
both scenarios passed:

- `pinned` (N-1 is `v0.2.0`): every Round 16 to 18 plant survived; N-1's full save dropped the
  Round 19 case fields (`member_count` reads 5, not 1,250; origin role and routing read not
  recorded); the `events_routing` choices and the source test report survived.
- `self-forward` (N-1 is this branch): every plant survived, the Round 19 case fields included.

## Gates

`check_docs.py` (92 pages), `build_release_notes.py --check`, `build_app_knowledge.py --check`
(1,315 chunks), `npm run docs:bundle` and `npm run docs:check`, `tsc --noEmit`, `npm run lint`,
`check_version.py`, the ruff fatal set, `take.py --check-only`, `scripts/test_rollback_lane.py`
(49), `backend/tests/test_round20_rel_screenshots.py` (108),
`backend/tests/test_round20_rel_records.py` (12), the copy and relative-time guards with the
wizard, Add a source and What's new tests (18 files, 166 tests), and the first-paint test on a
stamped build (33; entry chunk 316,709 B). The backend records, release and docs tests: 999
passed, 1 skipped, 1 failed, the Round 13 start-here test, which fails at the base commit too
until part 2a updates HANDOFF.
