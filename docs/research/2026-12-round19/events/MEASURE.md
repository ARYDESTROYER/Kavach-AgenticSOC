# Logs explorer: measured budgets (EVT, SPEC 7.3 and 7.4)

This page records the Logs explorer's performance budgets, measured with
`measure-explorer.mjs` (beside this file) on a production build against the seeded Demo,
and which table variant shipped and why. The block under Results is the release figure: the
integrated tree (`claude/round19` at `d0f2cb5f`) measured on 2026-12-14 on an idle 4-CPU
machine running nothing else. The runs before it, in the table below, were taken on 2026-12-13
on a machine shared with other agents' builds and tests, so their numbers are indicative; each
run records its load average.

## How to run

1. Build the Web Console stamped, as CI builds it:
   `TLSOC_RELEASE_CHANNEL=testing TLSOC_BUILD_SHA=$(git rev-parse HEAD) TLSOC_BUILD_DATE=2026-12-13T00:00:00Z npm run build:app`
   in `webui/`.
2. Start a seeded Demo backend (`run-demo.sh` with `DEMO_MODE=seeded`, or uvicorn with the
   same environment and `POST /api/demo/enable {"mode": "seeded"}`), then serve the build
   with `BACKEND_URL=http://127.0.0.1:<backend> npx vite preview --port <web> --strictPort`.
   Never measure the Vite dev server.
3. `EXPLORER_URL=http://127.0.0.1:<web> node docs/research/2026-12-round19/events/measure-explorer.mjs`.
   It writes `measure-results.json` and the block below, and exits 1 when a budget fails.

Playwright Chromium at 1440 x 900, unthrottled, signed in as Admin. It measures twenty
cold loads of `#/logs?from=now-24h&to=now`, each a first visit (signed in, with nothing of
Logs remembered in the browser: since the review fix, the budgeted loads use clean storage;
three loads by a returning viewer are reported apart), ten refinements typed in the query bar,
nine "Load 200 more" clicks on the 14-day window to 2,000 rows with 30 scrolls of 600 px,
and 60 seconds of Live. Zero requests while the tab is hidden is held by Vitest
(`LogsExplorer.test.tsx`, "reads nothing while the tab is hidden").

## Which variant shipped, and why

**Windowed rows above 400, plain rows up to 400.** Every run, in order (the block at the
end is the last one, on the shipped code):

| Run (UTC) | Code | Load average (start, end) | Scroll frame p95 | CLS during load, max | Longest task during load | Request to paint p95 | Other misses |
|---|---|---|---|---|---|---|---|
| 04:24 | plain rows | 1.49 | 33.4 ms | 0.154 | 205 ms | 524.9 ms | none |
| 04:36 | windowed | 4.12, 4.39 | 33.3 ms | 0.237 | 201 ms | 391.6 ms | none |
| 04:44 | windowed, memoised rows, strip and legend held | 2.08, 1.69 | 16.8 ms | 0.354 | 212 ms | 381.4 ms | none |
| 05:00 | plus the strip held from the first draw and the first 60 rows first | 2.41, 3.74 (7 in between) | 16.8 ms | 0.007 | 237 ms | 462.7 ms | first rows, refinement INP and CLS (the refinements still set the text without keys) |
| 05:21 | plus focus return, refinements typed | 1.69, 8.20 | 33.4 ms | 0.007 | 159 ms | 444.6 ms | none |
| 05:30 | same | 1.99, 3.14 | 33.3 ms | 0.007 | 139 ms | 322.1 ms | none |
| 05:50 | shipped (layout and paint contained) | 1.93, 0.69 | 33.3 ms | 0.007 | 151 ms | 310.1 ms | none |
| 07:48 | review fix: plain row cells, one wrapper less; budgeted loads now first visits | 2.04, 1.56 | 16.8 ms | 0.237 | 215 ms | 373.7 ms | first rows, CLS (found below) and the longest task |
| 07:56 | plus the field lists wait for the field names as one line | 2.62, 1.00 | 16.7 ms | 0.032 | 145 ms | 278.0 ms | none |
| 2026-12-14 00:58 | the integrated tree `d0f2cb5f`, idle machine (the release figure) | 0.75, 0.28 | 16.8 ms | 0.027 | 117 ms | 267.1 ms | none |

- **Scroll.** With 2,000 plain rows in the table, scrolling held about 30 frames a second
  (frame p50 33.4 ms, p95 66.6 ms in a separate probe), while 200 plain rows scrolled at
  60 (16.7 ms). An empty page scrolled the same way reads 16.7 to 16.8 ms. So D18's
  windowing was built: above 400 rows `EventTable` draws the rows in the viewport plus 20
  above and below between two spacer rows, with the heights measured from a drawn row,
  `aria-rowcount` on the table and `aria-rowindex` on every row. The keyboard (`j`, `k`,
  arrows) and the open row bring a row that is not drawn into view before focusing it, and
  closing the sheet returns focus to the open row. Rows are memoised, so a scroll draws
  only the rows it adds; at 2,000 rows the table draws about 64. Plain rows stay up to 400
  rows (every first page of 200, a source's Browse, a case's events), so the browser's own
  find reaches every row there.
  **Windowing halves the frame time but does not hold the budget on this machine.** The
  frame p50 is 16.7 ms in every windowed run, and the p95 passed once (16.8 ms at load
  2.1) and reads 33.3 ms in the others: a 600 px step every 50 ms adds about 16 rows, and
  on four shared CPUs with software rendering 5 to 20 per cent of frames then take two
  vsyncs (8 to 20 of about 88 frames in four repeated scrolls at load 5). Two variants made
  it worse and were dropped: adding the margin a few rows a frame (37 to 56 of about 90
  frames dropped) and a composited layer for the table; replacing the row's `:has()` focus
  rule with `:focus-within` changed nothing. This budget is an open issue for the
  integration measurement on a quiet machine. The review fix took the next step: each event
  cell is now a plain `td` (the table primitive's cell carried two checkbox selectors, one a
  `:has()`, on every cell a scroll mounts) and an events row draws its level without a
  wrapper, so a row is about 20 elements and 3.3 KB of markup. The scroll p95 then read
  16.7 and 16.8 ms in the two runs that followed (loads 2.0 to 2.6). The orchestrator's
  quiet-machine run is still the one that counts: on the integrated tree on an idle machine
  (2026-12-14) the p95 reads 16.8 ms, inside the budget with the 0.5 ms jitter allowance, so
  the shipped rows hold it and no further slimming is needed.
- **Layout shift on a cold load.** The source strip arrived with the first answer and
  pushed the chart and the rows down (two lines of chips and the Queries sent toggle in
  the Demo: about 108 px), and the chart's legend line appeared with its data (22 px). The
  chart now keeps its legend line while it loads, and Logs keeps the strip's height from
  the viewer's last visit (one line at first, remembered per browser in
  `soc.logs.strip-height.wide` and `.phone`) from the very first draw until the first
  answer names the sources: 0.007 in every run since for a returning viewer.
  **First visits (review RC-07).** The 0.237 a first visit measured came from two shifts in
  one frame, not from the strip alone: the strip grew by 68 px when the first answer landed
  (0.027 by itself), and in the same frame the field sidebar's Other fields section, drawn
  at y = 392 under an empty Common list, was pushed about 500 px down when the field names
  arrived. A layout shift's score multiplies the moved area by the largest distance any
  node moved in that frame, so the two together read 0.23. The field lists now wait as one
  line ("Loading the fields") until the field names land, and a Common field keeps its row
  while its share is counted. A first visit now reads 0.031 to 0.032 in every run (eight
  traced, twenty measured), well inside the 0.1 budget; the rest is the strip's one move by
  the difference between one line and its real height.
- **Long task.** The first page of 200 rows rendered as one task of 100 to 190 ms under
  load. A table that mounts with more than 60 rows now draws 60 first and the rest in a
  React transition just after, so the first rows paint sooner and the rest render in
  slices (the task after the answer is now 50 to 130 ms). A table already on screen draws
  a new answer whole, so a refinement never shows a part of its rows. The longest tasks
  left on a cold load belong to the Console's start (the entry and the shell), before Logs
  draws.
- **Request to paint** includes the Demo backend's own search time; the browser's share
  (answer received to first row painted) is reported apart in the block, and the misses
  in the 05:00 and 05:21 runs came with load averages of 7 to 8 from the other builds on
  the machine.

Two corrections to the script itself, made while reading its first results:

- **Blank frames.** The first sampler counted the frames of a legitimate empty answer
  ("No events match") as blank, because its empty-state check read the first `h3` on the
  page (the field list's), and a sampler from one refinement kept running into the next.
  It now checks the explorer's own `[data-empty-state]` and stops each sampler when the
  next starts. With that, the ten refinements show zero blank frames: the rows on screen
  stay, under a veil, until the answer lands.
- **Frame budget.** `requestAnimationFrame` deltas at 60 Hz read 16.6 to 16.9 ms from
  timer jitter even on an empty page, and a dropped frame reads about 33.3 ms. The frame
  check allows 0.5 ms of that jitter over 16.7 ms; it still fails on any run that drops
  one frame in twenty.

## Results

<!-- measure-explorer:start -->
Measured 2026-12-14T00:58:37.655Z on http://127.0.0.1:<web> (the integrated tree `d0f2cb5f`, stamped build, idle machine); load average 0.75, 1.04, 1.26 on 4 CPUs at the start, 0.33 to 0.90 (1 minute) during the run.

| Measure | Value | Budget | Result |
|---|---|---|---|
| First rows p95 (ms) | 587.5 | 1000 | pass |
| Request to paint p95 (ms) | 267.1 | 400 | pass |
| Chart ready p95 (ms) | 620.9 | 1500 | pass |
| CLS during load, max | 0.027 | 0.1 | pass |
| Longest task during load (ms) | 117 | 200 | pass |
| Field shares p95 (ms) | 819.8 | 2000 | pass |
| First page bytes | 101677 | 120000 | pass |
| Mean row bytes | 508 | 600 | pass |
| Refinement INP max (ms) | 72 | 200 | pass |
| Refinement CLS max | 0 | 0.02 | pass |
| Blank frames | 0 | 0 | pass |
| Load more INP max (ms) | 64 | 200 | pass |
| Scroll frame p95 (ms) | 16.8 | 16.7 | pass |
| Longest task while scrolling (ms) | 0 | 200 | pass |
| Live requests in 60 s | 12 | 13 | pass |

Request to paint p50 181.6 ms; the browser's share (answer received to first row painted) p95 104 ms. CLS for a returning viewer (the strip's height remembered), max of 3: 0. Rows after Load more: 2000; windowed, 64 rows drawn.
<!-- measure-explorer:end -->
