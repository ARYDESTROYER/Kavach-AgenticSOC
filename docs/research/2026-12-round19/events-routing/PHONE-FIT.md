# Phone fit of the Case Manager queue band (Round 19, EVR)

The results of `measure-phone-fit.mjs` beside this file (its header names the checks F1 to F5 and
the layouts), run on 2026-12-13 in the EVR fix round against the seeded Demo with the package's
Console, through Playwright route interception for the Event activity reads (the Demo has no Event
activity until the events corpus, package EVT, is merged). Both themes, deviceScaleFactor 1. The
`desktop-wide` layout stores the widest queue (680px) before the page loads, as a person who drags
the split to its widest would have it.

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
