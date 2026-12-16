# Direction A: Careful evolution

Package CHATUI, Round 20. Direction A is the first draft's design, revised against the
critique: the mockup and the 16 screenshots that were in `../../mockup/` until the design
direction review, kept here unchanged for the record. The SPEC text that described it is
`../../SPEC.md` at commit `7d1bfb65` (sections 2 and 6 of that version).

- Mockup: `chat-mockup.html` (standalone; `?view=start|answer|running|logs|brief`,
  `&theme=light|dark`, `&device=desktop|phone`, `&starts=rows` for the start suggestions as rows).
- Renders: `render-mockup.mjs`, then WebP at quality 82.
- Judged in the review with B, C and D (`../../SPEC.md` section 6.0): total 19 of 30 (appeal 6,
  analyst 6, build 7). Its strengths (the lowest build risk, the primary-tinted mark that matches
  the shell's brand tile, ghost pills, the honest copy) and its faults (text rows inset 16 px from
  the boxes, wide blocks breaking out by 60 px at 1440 so adjacent blocks sit on two edges, the
  weakest alert against event salience, a touch-up rather than a rework) are recorded there.
