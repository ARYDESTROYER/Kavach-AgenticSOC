# Round 20 HEALTH: measurements

The budgets of SPEC section 9.4, measured on 2026-12-16 with `measure-health.mjs` (beside this
file) against a stamped production build (`npm run build:app`, served by `vite preview`) and a
Demo backend, on a shared four-CPU sandbox with other builds running. Five runs per theme and
width; the table gives the median and the worst. The backend-only figures come from part 1
(`HANDOFF-part2.md` section 5) and are repeated here so the budget table is whole.

## Results

| Measure | Seeded Demo | Live Demo | Budget | Holds |
|---|---|---|---|---|
| Route time, warm, 50 reads 0.1 s apart (Node, signed in) | p50 8.6 ms, p95 11.2 ms | p50 7.1 ms, p95 11.8 ms | p95 under 50 ms | yes |
| Route time, cold (first read after start, store sizes cold), part 1 | 336 ms | | under 400 ms | yes |
| Payload `history=hour` | 18,357 B | 10,139 B | under 40 KiB | yes |
| Payload `history=day` | 8,346 B | 8,265 B | under 64 KiB | yes |
| Payload `history=none` / support summary | 7,858 B / 5,892 B | 7,982 B / 6,016 B | | |
| Payload with 200 sources, every key a super administrator sees, part 1 | `hour` 34,371 B, `day` 29,185 B | | as above | yes |
| Navigation to the verdict word, 1440 px light | 512 ms, worst 655 ms | 489 ms, worst 768 ms | under 1,000 ms | yes |
| Navigation to the verdict word, 1440 px dark | 486 ms, worst 730 ms | 522 ms, worst 717 ms | under 1,000 ms | yes |
| Navigation to the verdict word, 390 px light | 341 ms, worst 366 ms | 389 ms, worst 617 ms | under 1,000 ms | yes |
| Navigation to the verdict word, 390 px dark | 504 ms, worst 670 ms | 475 ms, worst 514 ms | under 1,000 ms | yes |
| Layout shift, navigation through 3 refreshes (every width and theme) | 0, worst 0 | 0, worst 0 | under 0.05 | yes |
| Layout shift of a refresh answered `503` (every width and theme) | 0 | 0 | under 0.01 | yes |
| Layout shift of a refresh with `ai.budget` null (every width and theme) | 0 | 0 | under 0.01 | yes |
| Long tasks over 50 ms during 3 refreshes | 0 in 20 runs | 0 in 20 runs | 0 | yes |
| axe violations, loaded, 1440 px and 390 px, both themes | 0 | 0 | 0 | yes |
| Horizontal overflow at 360 px, both themes | 0 px | 0 px | 0 px | yes |
| Health lazy chunks (minified, uncompressed), after the review | `HealthSection-*.js` 51,244 B, `HealthGroups-*.js` 35,111 B | | each under 60 KB | yes |
| Entry chunk, stamped build, after the review | 317,011 B (+389 B over 316,622 B) | | HEALTH's 400 B (DECISIONS) | yes |
| Sampler tick, p95 of 360 ticks, part 1 | CPU 2.04 ms | | under 5 ms | yes |
| Request middleware overhead, part 1 | 1.59 microseconds | | under 20 microseconds | yes |

## Found and fixed by the measurement

- **A failed refresh moved the page on a phone.** The first seeded run read a layout shift of
  0.0291 at 390 px for the refresh answered `503`: "Refresh failed · figures from {time}" with
  "Try again" took three lines where "Checked {time}" took one. The Checked line now keeps two
  lines below 640 px and the failed line is one text flow with "Try again" inline, so its height
  is 40 px in every state at 360 px and 390 px and 24 px at 1440 px (measured in each state:
  checked, failed, planned update). The table above is the run after the fix.
- **Long tasks on the live Demo were the shell's after-load work.** With the refreshes starting
  1 s after the verdict, 7 of the 20 live runs (none of the seeded ones) caught one task of 57
  to 61 ms. With no refresh at all, three six-second windows on the Health page and three on
  Appearance read no long task once the page had settled, and three refreshes read none either,
  so the task belongs to the shell's work just after a load (deferred chunks and the first live
  frames), not to a Health refresh. The script now starts the refreshes 3 s after the verdict
  (`--settle`, recorded in its header); the live figures above use it, the seeded ones used 1 s.

## The chunk budget, met after the review

The review (HEALTH-C6) asked for the split below. The eight groups are now their own lazy
chunk, `HealthGroups-*.js`, which `HealthSection` starts loading when it mounts, in parallel
with its first read, and the figures show once both have arrived (so nothing fills in two
steps). `bundle-first-paint.test.ts` holds each Health chunk under 60,000 B and off the
entry's static imports and preloads. The figures above include the review's Explain
builders (`explain.ts`). The paragraph below is the part 2 record before the split.

- **The Health chunk was 72,275 B against 60 KB.** All of it is Health's own code (source map
  attribution of the built chunk): `copy.ts` 15.5 KB (the 45 checks' title and detail builders,
  the 20 Not measured reasons and the closed word tables HEALTH-D26 requires the Console to hold),
  the eight groups 31 KB, `health-view.ts` 5.2 KB, the status panel 4.1 KB, the trend chart
  3.1 KB, the polling hook 2.5 KB, the rest under 2.8 KB each. Shared primitives (Panel,
  KpiStrip, SegmentedControl, Dialog, the time module) are in shared chunks and not counted.
  Moving the per-check argument table into the tests saved about 2 KB. What would meet the
  budget is a second lazy chunk for the eight groups (about 33 KB) fetched in parallel with the
  section; it was not done because the bytes fetched would be the same and the page would gain a
  second request and a placeholder for the groups. Gzip transfer is 22.8 kB. A decision for the
  integration review.

## How to run

```bash
cd webui && TLSOC_RELEASE_CHANNEL=testing TLSOC_BUILD_SHA=$(git rev-parse HEAD) \
  TLSOC_BUILD_DATE=2026-12-16T00:00:00Z npm run build:app
BACKEND_URL=http://127.0.0.1:<backend> npx vite preview --port <web> --strictPort
node docs/research/2026-12-round20/health/measure-health.mjs --url http://127.0.0.1:<web> \
  --api http://127.0.0.1:<backend> --runs 5
```

with a Demo backend started by `DEMO_MODE=seeded ./scripts/run-demo.sh` (or `live`), sign-in
Admin / Admin@123. The JSON lands in the system temp folder as `health-measure-results.json`
unless `--out` names another file.
