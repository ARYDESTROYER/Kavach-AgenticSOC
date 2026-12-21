# Phone fit of the Case Manager queue band (Round 19, EVR)

The results of `measure-phone-fit.mjs` beside this file (its header names the checks F1 to F5 and
the layouts). The first section is the release run, on the integrated tree on an idle machine,
with a check on the Demo's real Event activity cases. The second is the EVR fix round's run on
2026-12-13 against the seeded Demo with the package's Console, through Playwright route
interception for the Event activity reads (the Demo had no Event activity until the events
corpus, package EVT, was merged). Both themes, deviceScaleFactor 1. The `desktop-wide` layout
stores the widest queue (680px) before the page loads, as a person who drags the split to its
widest would have it.

## Integrated tree on an idle machine (2026-12-14)

The integrated Round 19 tree, `claude/round19` at `d0f2cb5f`, built stamped (entry chunk
316,622 B) and served by `vite preview` over the seeded Demo backend, on a 4-CPU machine running
nothing else (load average 0.24 at the start, 0.28 to 0.88 during the run, 0.69 at the end).
The script as written, both themes, every layout, still answering the Event activity reads by
route interception (four of the Demo's active cases marked as Event activity). Exit code 0:
every check passes, with the same figures as the fix round.

```bash
node docs/research/2026-12-round19/events-routing/measure-phone-fit.mjs \
  --url http://127.0.0.1:<web> --api http://127.0.0.1:<backend> --themes light,dark
```

| Theme | Layout | F1 band, scroll/client and room left (Active; Event activity) | F2 page | F3 name | F4 counts | F5 segment (queue width) |
|---|---|---|---|---|---|---|
| light | desktop-wide | pass (656/656, 86px free; 656/656, 51px free) | n/a | pass "Event activity, 4 not investigated" | pass (4 rows) | pass word and count (680px) |
| light | desktop-2560 | pass (496/496, 77px free; 496/496, 77px free) | n/a | pass "Event activity, 4 not investigated" | pass (4 rows) | pass glyph and count (520px) |
| light | desktop-1920 | pass (437/437, 40px free; 437/437, 40px free) | n/a | pass "Event activity, 4 not investigated" | pass (4 rows) | pass glyph and count (461px) |
| light | desktop-1440 | pass (316/316, 23px free; 316/316, 23px free) | n/a | pass "Event activity, 4 not investigated" | pass (4 rows) | pass glyph and count (340px) |
| light | desktop-1280 | pass (316/316, 23px free; 316/316, 23px free) | n/a | pass "Event activity, 4 not investigated" | pass (4 rows) | pass glyph and count (340px) |
| light | phone-390 | pass (334/334, 21px free; 334/334, 21px free) | pass (390, 390) | pass "Event activity, 4 not investigated" | pass (4 rows) | pass glyph and count (358px) |
| light | phone-360 | pass (304/304, 11px free; 304/304, 11px free) | pass (360, 360) | pass "Event activity, 4 not investigated" | pass (4 rows) | pass glyph and count (328px) |
| dark | desktop-wide | pass (656/656, 86px free; 656/656, 51px free) | n/a | pass "Event activity, 4 not investigated" | pass (4 rows) | pass word and count (680px) |
| dark | desktop-2560 | pass (496/496, 77px free; 496/496, 77px free) | n/a | pass "Event activity, 4 not investigated" | pass (4 rows) | pass glyph and count (520px) |
| dark | desktop-1920 | pass (437/437, 40px free; 437/437, 40px free) | n/a | pass "Event activity, 4 not investigated" | pass (4 rows) | pass glyph and count (461px) |
| dark | desktop-1440 | pass (316/316, 23px free; 316/316, 23px free) | n/a | pass "Event activity, 4 not investigated" | pass (4 rows) | pass glyph and count (340px) |
| dark | desktop-1280 | pass (316/316, 23px free; 316/316, 23px free) | n/a | pass "Event activity, 4 not investigated" | pass (4 rows) | pass glyph and count (340px) |
| dark | phone-390 | pass (334/334, 21px free; 334/334, 21px free) | pass (390, 390) | pass "Event activity, 4 not investigated" | pass (4 rows) | pass glyph and count (358px) |
| dark | phone-360 | pass (304/304, 11px free; 304/304, 11px free) | pass (360, 360) | pass "Event activity, 4 not investigated" | pass (4 rows) | pass glyph and count (328px) |

### Real Demo data (no route interception)

The merged Demo seeds three real Event activity cases (53, 26 and 7 events in this run; the
counts follow the clock), so a short check of its own (not committed) opened the Case
Manager Event activity scope on that data, with nothing intercepted, at phone-390, phone-360
and desktop-1280 in both themes, using the script's measures: F1 (the band row's
`scrollWidth` at most its `clientWidth`, in Active and in Event activity), F2 (no sideways
page scroll on a phone) and whether each row's event count sits inside its row. Every check
passes.

| Theme | Layout | F1 band, scroll/client and room left (Active; Event activity) | F2 page | Scope name | Event counts inside each row |
|---|---|---|---|---|---|
| light | phone-390 | pass (334/334, 21px free; 334/334, 21px free) | pass (390, 390) | "Event activity, 3 not investigated" | pass (53 events, 26 events, 7 events) |
| light | phone-360 | pass (304/304, 11px free; 304/304, 11px free) | pass (360, 360) | "Event activity, 3 not investigated" | pass (53 events, 26 events, 7 events) |
| light | desktop-1280 | pass (316/316, 23px free; 316/316, 23px free) | n/a | "Event activity, 3 not investigated" | pass (53 events, 26 events, 7 events) |
| dark | phone-390 | pass (334/334, 21px free; 334/334, 21px free) | pass (390, 390) | "Event activity, 3 not investigated" | pass (53 events, 26 events, 7 events) |
| dark | phone-360 | pass (304/304, 11px free; 304/304, 11px free) | pass (360, 360) | "Event activity, 3 not investigated" | pass (53 events, 26 events, 7 events) |
| dark | desktop-1280 | pass (316/316, 23px free; 316/316, 23px free) | n/a | "Event activity, 3 not investigated" | pass (53 events, 26 events, 7 events) |

## EVR fix round (2026-12-13)

The scope control holds five segments here: Active, Mine, Event activity, Review (with the Demo's
4 waiting reviews) and All. "Room left" is the space between the scope control and the live dot
and view menu after it, past the band's 6px gap.

| Theme | Layout | F1 band, scroll/client and room left (Active; Event activity) | F2 page | F3 name | F4 counts | F5 segment (queue width) |
|---|---|---|---|---|---|---|
| light | desktop-wide | pass (656/656, 86px free; 656/656, 51px free) | n/a | pass "Event activity, 4 not investigated" | pass (4 rows) | pass word and count (680px) |
| light | desktop-2560 | pass (496/496, 77px free; 496/496, 77px free) | n/a | pass "Event activity, 4 not investigated" | pass (4 rows) | pass glyph and count (520px) |
| light | desktop-1920 | pass (437/437, 40px free; 437/437, 40px free) | n/a | pass "Event activity, 4 not investigated" | pass (4 rows) | pass glyph and count (461px) |
| light | desktop-1440 | pass (316/316, 23px free; 316/316, 23px free) | n/a | pass "Event activity, 4 not investigated" | pass (4 rows) | pass glyph and count (340px) |
| light | desktop-1280 | pass (316/316, 23px free; 316/316, 23px free) | n/a | pass "Event activity, 4 not investigated" | pass (4 rows) | pass glyph and count (340px) |
| light | phone-390 | pass (334/334, 21px free; 334/334, 21px free) | pass (390, 390) | pass "Event activity, 4 not investigated" | pass (4 rows) | pass glyph and count (358px) |
| light | phone-360 | pass (304/304, 11px free; 304/304, 11px free) | pass (360, 360) | pass "Event activity, 4 not investigated" | pass (4 rows) | pass glyph and count (328px) |
| dark | desktop-wide | pass (656/656, 86px free; 656/656, 51px free) | n/a | pass "Event activity, 4 not investigated" | pass (4 rows) | pass word and count (680px) |
| dark | desktop-2560 | pass (496/496, 77px free; 496/496, 77px free) | n/a | pass "Event activity, 4 not investigated" | pass (4 rows) | pass glyph and count (520px) |
| dark | desktop-1920 | pass (437/437, 40px free; 437/437, 40px free) | n/a | pass "Event activity, 4 not investigated" | pass (4 rows) | pass glyph and count (461px) |
| dark | desktop-1440 | pass (316/316, 23px free; 316/316, 23px free) | n/a | pass "Event activity, 4 not investigated" | pass (4 rows) | pass glyph and count (340px) |
| dark | desktop-1280 | pass (316/316, 23px free; 316/316, 23px free) | n/a | pass "Event activity, 4 not investigated" | pass (4 rows) | pass glyph and count (340px) |
| dark | phone-390 | pass (334/334, 21px free; 334/334, 21px free) | pass (390, 390) | pass "Event activity, 4 not investigated" | pass (4 rows) | pass glyph and count (358px) |
| dark | phone-360 | pass (304/304, 11px free; 304/304, 11px free) | pass (360, 360) | pass "Event activity, 4 not investigated" | pass (4 rows) | pass glyph and count (328px) |

What changed in the fix round (findings RC-3 and X3), and why:

- **The count shows at every width.** Beside the dashed circle the Event activity segment shows its
  count as a bare number (no pill, about 11px for one digit, 22px for "99+"), so a sighted person
  sees how many cases wait at 1280, 1440, 1920, 2560, 390 and 360 wide. The tooltip and the
  accessible name, "Event activity, {n} not investigated", are unchanged.
- **The word shows from a 40rem (640px) queue.** At 28rem (the SPEC's figure) the first row also
  holds the live word, Refresh and the sort control: measured, it overflowed by 70px at 1920 wide
  (461px queue) and by 74px at 2560 wide (520px queue). With the word and its pill the row fits from
  a 640px queue, which the split reaches when a person widens the queue (`desktop-wide`, 51px
  left). Every default layout shows the glyph and the count.
- **Beside the fifth scope the live word waits for a 36rem queue and the sort's name for 36rem**
  (31rem otherwise). Before the fix the Event activity scope overflowed a 2560-wide layout by 32px
  ("Most events" is the longest sort name) and left 7px at 1920; it now leaves 77px and 40px, room
  for a two-digit review count (about 7px a digit) and "99+".
- Nothing else in the product linked to the scope; the noise flow's Event activity lane, the
  Metrics Event routing panel and the Settings Event routing group now open it
  (`queueScope: 'events'`).
