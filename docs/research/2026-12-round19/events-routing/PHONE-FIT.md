# Phone fit of the Case Manager queue band (Round 19, EVR)

The results of `measure-phone-fit.mjs` beside this file (its header names the checks F1 to F4 and
the layouts), run on 2026-12-13 against the seeded Demo with the package's Console, through
Playwright route interception for the Event activity reads (the Demo has no Event activity until
the events corpus, package EVT, is merged). Both themes, deviceScaleFactor 1.

The scope control holds five segments here: Active, Mine, Event activity, Review (with the Demo's
4 waiting reviews) and All. "Room left" is the space between the scope control and the live dot
and view menu after it, past the band's 6px gap. Below a 22rem queue the segments are slimmer
(6px a side), 8px a side from 22rem and the usual 10px from 26rem; the first run, with 8px below
24rem, left 3px at 360 wide, so a two-digit review count would have cut the row there.

| Theme | Layout | F1 band, scroll/client and room left (Active; Event activity) | F2 page | F3 name | F4 counts |
|---|---|---|---|---|---|
| light | desktop-1440 | pass (316/316, 35px free; 316/316, 35px free) | n/a | pass "Event activity, 4 not investigated" | pass (4 rows) |
| light | desktop-1280 | pass (316/316, 35px free; 316/316, 35px free) | n/a | pass "Event activity, 4 not investigated" | pass (4 rows) |
| light | phone-390 | pass (334/334, 33px free; 334/334, 33px free) | pass (390, 390) | pass "Event activity, 4 not investigated" | pass (4 rows) |
| light | phone-360 | pass (304/304, 23px free; 304/304, 23px free) | pass (360, 360) | pass "Event activity, 4 not investigated" | pass (4 rows) |
| dark | desktop-1440 | pass (316/316, 35px free; 316/316, 35px free) | n/a | pass "Event activity, 4 not investigated" | pass (4 rows) |
| dark | desktop-1280 | pass (316/316, 35px free; 316/316, 35px free) | n/a | pass "Event activity, 4 not investigated" | pass (4 rows) |
| dark | phone-390 | pass (334/334, 33px free; 334/334, 33px free) | pass (390, 390) | pass "Event activity, 4 not investigated" | pass (4 rows) |
| dark | phone-360 | pass (304/304, 23px free; 304/304, 23px free) | pass (360, 360) | pass "Event activity, 4 not investigated" | pass (4 rows) |

A larger review count widens the Review segment by about 7px a digit, within the room left at
every layout above. The Event activity segment shows its glyph alone below a 22.5rem queue (all
four layouts here), adds its count badge from 22.5rem and puts its word in place of the glyph from
34rem; its tooltip and its accessible name carry the count at every width (F3).
