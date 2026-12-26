---
title: Documentation screenshots
description: Retake every README, install guide, Help Center and What's new screenshot in one pass, from a fresh install and from the seeded Demo, with the privacy and fit checks that keep each image honest.
---

# Documentation screenshots

Every image under `docs/assets/screenshots/`, `docs/assets/releases/0.2.1/`,
`docs/assets/releases/0.2.2/` and `docs/assets/guides/console/` is a target of one pipeline,
`scripts/screenshots/`. One command retakes them all from the build in the checkout, so the
images match the release that ships them. The 0.2.0 and earlier release images are history and
are not retaken.

```bash
backend/.venv/bin/python scripts/screenshots/take.py
backend/.venv/bin/python scripts/screenshots/take.py --check-only
backend/.venv/bin/python scripts/screenshots/take.py --only install-04c-test --report /tmp/shots.json
```

| Option | What it does |
| --- | --- |
| `--scene fresh`, `--scene demo`, `--scene all` | The scenes to run, `all` by default (the fresh scene, then the Demo) |
| `--only ID[,ID...]` | Takes only these targets. Their scene replays the steps before them without capturing |
| `--list` | Prints every target and exits |
| `--check-only` | Runs nothing: checks the manifest, the step table, every output file and every reference to an image |
| `--report PATH` | Writes the run report (JSON). Inside the repository it may go only under the research folder |

The command exits 0 when every requested target was written or unchanged, 1 when one failed,
and 2 for a setup problem. A full run takes about 15 minutes.

## What it needs

The backend virtual environment (`backend/.venv`), the Console's `node_modules` with Vite,
Playwright and its Chromium, ImageMagick (`convert`, or `magick`; set `SHOTS_CONVERT` to name
another) and OpenSSL. Playwright is looked up in `PLAYWRIGHT_MODULE`, then in `webui/`, then
beside the script, then in the global npm root. When the browsers live outside your home
folder, set `PLAYWRIGHT_BROWSERS_PATH`; it is passed through.

Before any process starts, the run checks these and stops with one sentence when one is
missing. It refuses to run while `backend/.env` exists: that file would hand the fresh install
real provider keys. The Demo scene's Console builds the Help Center bundle first, so the
documentation toolchain (`.docs-venv` with MkDocs) must be ready; when it is not, the run
prepares it once with `npm run docs:bundle`.

Every process the run starts gets a short allowlist of environment variables (`PATH`, `HOME`,
`LANG=C.UTF-8`, `TZ=UTC`, `PLAYWRIGHT_BROWSERS_PATH` when set, and the scene's own values),
never a provider key, an `AWS_*` value or a proxy. Each one runs in its own process group and
is stopped, and confirmed gone, on every exit path. Loopback ports are chosen free; set
`SHOTS_BACKEND_PORTS` and `SHOTS_WEB_PORTS` (for example `18651-18654`, or one port such as
`18657`) to keep the backend and the Console in a range. The fresh scene's Elasticsearch
stand-in is never shown: it takes `SHOTS_STUB_PORTS` when set, else a random high port. A set
range is never left: when none of its ports is free, the run waits up to two minutes (a port
the fresh scene just closed stays busy for about a minute), then stops with a setup error.
`SHOTS_KEEP_PNG` names a folder outside the repository that keeps the raw captures, and a page
capture of any step that fails.

## The two scenes

**Fresh** is an empty install with sign-in on. A read-only Elasticsearch stand-in
(`es_stub.py`) serves the Demo's synthetic ECS records, copied into `all-logs-events-*` and
`all-logs-alerts-*` indices, over HTTPS with a throwaway CA named `Example internal CA
(documentation)`, and answers as the documented read-only key `agentic-soc-read` would. A
small `sitecustomize` module (`hosts_shim/`) makes the backend resolve `elasticsearch` on port
9200 to the Compose-like address `172.18.0.4` and sends connections for that address to the
stand-in, so the Console shows the address an operator types, `https://elasticsearch:9200`,
and Test connection runs every check for real. The backend runs under uvicorn `--loop asyncio`
(uvloop resolves and connects without the functions the shim replaces), from an empty working
folder, so it reads no `.env`. It runs with no cache server (`REDIS_URL` set empty), as
`scripts/run-demo.sh` does: the backend's default cache address names the Compose service the
scene does not run, so Health would otherwise read a cache server that is not answering. The
scene walks: create the first administrator, the second factor offer, sign out and sign in,
the four setup stages with the stepped Add a source flow (Connect, Test, Choose data, Review
and save, the saved source), the empty Console after launch, Settings, Health on the
in-memory store with no model key, the daily event review's Turn on dialog after one Test
connection of the saved source, then an account enrolled in two-factor sign-in through the
API (`totp.py` computes its codes) for the Enter your code step. Before the AI runtime capture
it checks that no provider key reads configured.

**Demo** starts `scripts/run-demo.sh` with `DEMO_MODE=seeded`, signs in with the Demo account
and visits each page a target needs, setting the theme through the personal preferences and the
viewport before each step. Its chat figures start a new chat each and ask a fixed question (or,
for the README figure, select the start screen's first suggestion); the investigator's reads
and evidence figures reinvestigate CASE-000005 once, which in Demo mode reads every source. A
step runs once for each theme, so it sets the Case Manager's saved layout (the queue folded or
shown, the case facts open or closed) before it loads the page instead of pressing a key that
toggles it, and it chooses the Event activity scope in the scope control, which has no address
key. The source test figure runs the test on every take.

The stand-in and the shim are capture tools. They are never shipped, never imported by the
application and never a test oracle: the real-cluster check is the operator probe
`scripts/probe_source_test.py`.

## Targets and steps

`scripts/screenshots/manifest.json` lists every target (61 today); `steps.json` lists every step
with its scene, the step it depends on and the callout keys it can resolve. `capture.mjs` holds
one function per step and refuses to start when its functions and `steps.json` differ. When a
step fails, its targets fail and the targets of every step that depends on it are reported
skipped.

A target names its output file, scene, step, viewport (`desktop`, 1440 CSS pixels wide, or
`phone`, 390 by 844), theme, an optional taller desktop height (900 to 1,600 CSS pixels), an
optional narrower desktop width (1,024 to 1,440 CSS pixels, for a featured crop of a column
that is wider than the crop at 1440), an optional element to scroll to the top of its pane, an
optional crop, its numbered callouts,
its `allow` entries, a `canvas` reason when the captured area holds a canvas, and every file
that uses it (`used_by`). A light and dark pair names each other in `pair`.

To add a target: add its step to `steps.json` (with the keys its callouts use), the step
function to `capture.mjs`, the target to `manifest.json`, reference the image from its page,
run the pipeline with `--only`, and run `backend/tests/test_round20_rel_screenshots.py`.

## Conventions

- Chromium at device scale factor 2: a desktop capture is 2880 pixels wide, a phone one 780 by
  1688. Locale `en-GB`, time zone UTC, reduced motion except on the sign-in pages.
- Captures show the build as it is: a source build reads `v0.2.2 · Testing`. A capture is never
  stamped Stable.
- WebP, at the first quality of 86, 80, 74, 68 and 62 that fits 250,000 bytes; light images
  have a mean luminance above 0.5 and dark ones below.
- Install guide, first-run and Help Center figures are light unless the manifest says
  otherwise; featured What's new highlights have a light and a dark image of the same size.
- A featured What's new figure is a crop of one 16:10 box of at most 752 by 470 CSS pixels, the
  same box in both themes, so its body text renders at 11 pixels or more in the 592 pixel wide
  dialog. The box starts 16 CSS pixels left of and above its element (`top` sets the space
  above, 0 to 64, for an element with something close above it), and an element whose top is
  off screen is first scrolled to the top of its pane. The chat page, the investigator's reads,
  the daily event review and the Health page are taken narrower than 1440 so the column or
  panel they show fits the box whole. A key guide's Console crop is the same kind of box, 608 by
  380, and names a `fit` column: for the shot that column is drawn so the crop's element is the
  box less 16 pixels a side, so a form wider than the box wraps inside the frame instead of
  being cut at its right edge.
- Numbered callouts are drawn over the page, then removed: a 3 pixel amber ring with a 1 pixel
  dark ink line inside it, and an amber disc with the number just outside the ring's left edge,
  centred on its height, so targets that touch keep their numbers beside their own rings. When
  that place would cover another ring or disc, or leave the frame, the disc takes the ring's
  top-left corner, then its top-right corner. Alt texts say "numbered callouts". Every
  callout's box must lie wholly inside the capture, and its centre and its four corners (inset 4
  pixels) must hit the target itself; scrolling the pane, a taller height or fewer callouts fix
  a figure that fails this.
- Before each capture the pointer is parked in a corner that hovers nothing interactive, so no
  card or row is drawn in its hover style. A target's `scroll` element is brought to the top of
  its pane, 24 pixels below the edge.

## Privacy

Before each capture the pipeline reads what the page shows: its text, every field's value (a
masked password is skipped unless it was revealed), the `placeholder`, `title`, `aria-label`
and `alt` attributes, and SVG text. A capture fails, and its file is not written, when any of
these shows a loopback address, a port the run chose, the temporary folder, the repository
path, the home folder, the host name or an address it resolves to, the user name, a password
or key the run generated, or the stand-in's private key. A distinctive user name is matched as
a word; a common account name (such as `root`, `user` or `admin`) or one under five characters
is matched only in a path or an account (`/root`, `root@host`), since the word itself is
ordinary copy. A string the documentation legitimately shows is accepted only through the
target's `allow` entry, with its reason, reviewed like code. Canvas pixels cannot be read, so a
target whose captured area holds a visible `canvas` fails unless its `canvas` field gives the
reason. The run report, and any error a scene prints, is scrubbed of the strings of every scene
the run took, not only the last one.

## The run report

The report lists, per target, its file, pixel size, bytes, the quality used, mean luminance,
duration, its status (`written`, `unchanged`, `failed` or `skipped`) and the reasons, and per
step the visible facts alt texts are written from, such as every Test connection check's id,
status and summary. Write alt texts from the report of the final run, since the Demo's counts
follow the clock. The report of the run that produced the committed images is kept with the
round's research notes in the repository.
