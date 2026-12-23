#!/usr/bin/env node
/**
 * Round-5 W0-E E4 — GATE 2: WCAG contrast checker (~zero-dep luminance math).
 *
 * Parses theme.css and asserts the semantic contrast axes clear their WCAG 2.x bar in
 * BOTH themes (DESIGN_STANDARD §6.3 / §1.2-1.4). Every axis resolves BOTH colors through
 * `resolveToken` (following `var(--slate-*)` aliases), so it measures the EFFECTIVE color
 * the browser paints — the same reason a "claimed AA" in-code comment can be wrong (§0).
 * Passing on the current W0-A palette proves G1 is real.
 *
 * Three bars, matched to WCAG + the standard's own methodology:
 *   1. STANDALONE TEXT (body + `*-text` tints) → ≥ 4.5:1 (WCAG AA normal text).
 *      Reference background = the ACTUAL `--card` in each theme. Semantic `*-text`
 *      tokens are additionally composited over their real 10% semantic wash, which
 *      is what Badge/Alert consumers paint; checking pure white missed regressions.
 *   2. ON-FILL `*-foreground` (badge/pill/button text ON a solid semantic fill) → ≥ 3:1.
 *      Badge/pill fills carry BOLD short text on a solid graphical fill — WCAG's
 *      3:1 large-text / UI-component bar governs (the primary-button axis is held to the
 *      stricter 4.5:1 since it is the main normal-weight CTA, and it clears it).
 *   3. NON-TEXT (focus ring, structural/interactive border, chart series, AND every
 *      severity/status/verdict SOLID FILL used as a graphic — badge chip, timeline node,
 *      gauge arc) → ≥ 3:1 (WCAG 1.4.11 graphical objects / UI components), measured on
 *      `--card`/`--background`. (`--medium` light was 2.97:1 → nudged to clear the bar.)
 *   4. GROUPED PANELS (Round 13, `.surface-panel`, the primary dashboard's modules). Every
 *      neutral step the recipe re-points inside a panel is measured against the PANEL, so
 *      nothing that is visible on the canvas vanishes into it:
 *      - TEXT → ≥ 4.5:1: body, secondary and link text on `--panel` and on the hovered
 *        row (`--panel-hover`); muted and secondary text on `--panel-muted` (secondary
 *        badges, chips); body text on the selected wash (`--panel-accent`); each semantic
 *        text step the panel swaps in (`--panel-<axis>-text`) on its 10% wash composited
 *        over the resting panel AND over the hovered row.
 *      - STRUCTURE → ≥ 3:1 (WCAG 1.4.11): `--panel-border-strong`, which the recipe makes
 *        the panel's `--input` and `--border-strong` (and, under increased contrast, its
 *        `--border`), against the panel and against the canvas its edge sits on.
 *      - SEPARATIONS, which keep the grouping and the in-panel states visible: the panel
 *        against the canvas (≥ 1.08:1; the 1.06:1 first draft read as no panel at all on a
 *        bright office display); muted against the panel (≥ 1.07:1, the canvas's own
 *        muted step, so a progress track or a `hover:bg-muted` patch never disappears);
 *        hover against the panel (≥ 1.10:1); and one notch (≥ 1.03:1, the canvas's own
 *        muted-to-hover step) from muted to hover and from hover to the selected wash, so
 *        the three states never collapse into one; the selected wash against the panel
 *        (≥ 1.10:1); and the KPI tiles' 30% hover wash of the selected step composited
 *        over the panel, held to what the SAME wash measures over the canvas, so a tile
 *        hover inside a panel is never weaker than it was on the canvas.
 *      A separation is not a WCAG text or UI-component bar: the panel is identified by its
 *      grouping, never by its edge, and increased contrast adds a ≥ 3:1 edge (theme.css).
 *   5. THE SIGN-IN PAGE (Round 16 SPEC D9; Round 17). Its identity canvas
 *      (`.login-auth-canvas`) re-points the Console tokens, so the pairs are measured with
 *      that block laid over each theme: body, secondary (`--muted-foreground` and the
 *      `--login-text-subtle` the canvas paints muted text in) and field-error text ≥ 4.5:1
 *      on the slab (`--background`) and on the canvas; the field edge `--input` ≥ 3:1 on
 *      the canvas and on the slab; the focus ring ≥ 3:1 on both. The shine button's
 *      gradient and the translucent field edge are raw values this token gate cannot
 *      see; gate-login-accents.mjs measures them.
 *   6. TEXT ON A SELECTED FILL. A selected tab or a pressed tile paints the selected fill
 *      (`--accent`, which a grouped panel re-points to `--panel-accent`), and muted text on
 *      the panel's selected wash is 4.2:1 in light. So a selected surface raises its muted
 *      text to the foreground ink (the selected runbook phase tab's caption, the pressed
 *      KPI tile), and the foreground is measured on both selected fills ≥ 4.5:1.
 *   7. THE HIGHLIGHTED MENU ROW (Round 18). The keyboard (or pointer) highlight in a menu,
 *      a select list and the command palette was the `--accent` wash alone, 1.27:1 against
 *      the popover in light and 1.09:1 in dark, which likely fails WCAG 1.4.11 focus
 *      indicator contrast. The highlighted row now carries a 2px leading rule in `--ring`
 *      (`menuHighlight` in lib/ui-recipes.ts), measured ≥ 3:1 against both colours it
 *      touches: the row's wash and the popover beside it.
 *
 * Usage:  node scripts/gate-contrast.mjs   (exit 0 = pass, 1 = fail)
 * Library: `checkContrast()` returns { ok, results[] } for the Vitest wiring.
 */
import fs from 'node:fs';
import { parseThemeCss, resolveTokenRgb, contrastRatio, ruleTokens, THEME_CSS_PATH } from './lib/theme-css.mjs';

const AA_TEXT = 4.5;
const AA_NONTEXT = 3.0;
const AA_ONFILL = 3.0; // bold badge/pill text on a solid fill = large-text/UI-component bar
/** Standalone tint/body text tokens — measured on the actual theme card (bar 1). */
const TEXT_AXES = [
  '--foreground',
  '--card-foreground',
  '--popover-foreground',
  '--muted-foreground',
  '--secondary-foreground',
  '--critical-text',
  '--high-text',
  '--medium-text',
  '--low-text',
  '--info-text',
  '--success-text',
  '--warning-text',
  '--danger-text',
];

/** Semantic axes rendered as small text over a 10% same-axis wash. */
export const TEXT_WASH_AXES = ['critical', 'high', 'medium', 'low', 'info', 'success', 'warning'];
const TEXT_WASH_ALPHA = 0.1;

/** On-fill `<axis>-foreground` on `<axis>` fill (bar 2 = 3:1; primary held to 4.5). */
const ON_FILL_AXES = [
  { axis: 'primary', bar: AA_TEXT }, // main CTA — normal-weight; clears 4.5 both themes
  { axis: 'critical', bar: AA_ONFILL },
  { axis: 'high', bar: AA_ONFILL },
  { axis: 'medium', bar: AA_ONFILL },
  { axis: 'low', bar: AA_ONFILL },
  { axis: 'info', bar: AA_ONFILL },
  { axis: 'success', bar: AA_ONFILL },
  { axis: 'warning', bar: AA_ONFILL },
  { axis: 'accent', bar: AA_ONFILL },
];

/** Non-text graphical/UI axes on card/background (bar 3 = 3:1). */
const NON_TEXT_AXES = [
  { name: 'ring on background', fg: '--ring', bg: '--background' },
  { name: 'ring on card', fg: '--ring', bg: '--card' },
  { name: 'border-strong on card', fg: '--border-strong', bg: '--card' },
  { name: 'input on card', fg: '--input', bg: '--card' },
  { name: 'chart-1 on card', fg: '--chart-1', bg: '--card' },
  { name: 'chart-2 on card', fg: '--chart-2', bg: '--card' },
  { name: 'chart-3 on card', fg: '--chart-3', bg: '--card' },
  { name: 'chart-4 on card', fg: '--chart-4', bg: '--card' },
  { name: 'chart-5 on card', fg: '--chart-5', bg: '--card' },
  { name: 'chart-6 on card', fg: '--chart-6', bg: '--card' },
  { name: 'chart-7 on card', fg: '--chart-7', bg: '--card' },
  { name: 'chart-8 on card', fg: '--chart-8', bg: '--card' },
];

/**
 * Severity / status / verdict SOLID FILLS (the `--<axis>` base token, NOT its `-text`
 * tint) used as a NON-TEXT graphic — a badge chip, a StageTimeline node, a gauge arc,
 * a severity dot. These carry meaning through color alone as a graphical object, so
 * WCAG 1.4.11 (3:1 vs the adjacent `--card`) governs. Distinct from the on-fill bar,
 * which measures the TEXT painted on top of the fill. Every distinct base token behind
 * palette.ts SEVERITY_COLOR / STATUS_COLOR / VERDICT_COLOR: severity red→…→blue-grey,
 * status green (success), status/verdict amber (warning).
 */
export const SEMANTIC_FILL_AXES = TEXT_WASH_AXES;

/** Text measured on a grouped panel (bar 4: AA normal text), at rest and on a hovered row.
 *  `--primary` is the default brand's link colour ("Review →", "View all", a case id); a
 *  custom brand is the operator's own. */
export const PANEL_TEXT_AXES = ['--foreground', '--muted-foreground', '--secondary-foreground', '--primary'];
/** Text measured on the panel's muted step: secondary badges and the flow's count chip
 *  (muted text), and a ghost link button's hover (`hover:bg-muted`, primary text). */
export const PANEL_MUTED_TEXT_AXES = ['--muted-foreground', '--secondary-foreground', '--primary'];
/** The panel against the canvas it sits on. */
export const PANEL_SEPARATION = 1.08;
/**
 * Round 17: the case Summary's modules are panels on the case pane, which is
 * `--background`, not the canvas. Each provenance icon tag (WCAG 1.4.11 graphical object,
 * 3:1) is measured on the panel and on the hovered row, through the tokens the panel
 * re-points (`--info-text` becomes `--panel-info-text` inside `.surface-panel`).
 */
export const PANEL_ICON_AXES = ['--panel-info-text', '--primary', '--muted-foreground', '--foreground'];
/**
 * Round 19 (UIX SPEC 5.3, D43): `SeverityWord`, the one severity grammar in a table row,
 * draws the band word in its `-text` token with no fill. Inside a panel those tokens are
 * re-pointed (`--critical-text` becomes `--panel-critical-text`), so each word is measured
 * on the panel's hovered row and on its selected wash (bar 4, AA text).
 */
export const SEVERITY_WORD_AXES = ['critical', 'high', 'medium', 'low', 'info'];
/**
 * Round 18: every fill the case Summary's graphics use as a cue on the panel, each at 3:1
 * (WCAG 1.4.11): the confidence and a home tactic (`--primary`), a runbook step done and a
 * met clock (`--success`), a missed due time, the overdue stretch and critical event ticks
 * (`--critical`), high, low and info event ticks, a suspicious reputation and the
 * false-positive share of the related mix (`--high`, `--low`, `--info`), the five risk
 * factors (`--chart-1` to `--chart-4`, `--chart-7`), and the panel text steps the Summary
 * draws where the light theme's own fill is under 3:1: medium event ticks and a low
 * reputation (`--panel-medium-text`), a clock due soon and the needs-human share of the
 * related mix (`--panel-warning-text`).
 */
export const SUMMARY_FILL_AXES = [
  'primary',
  'success',
  'critical',
  'high',
  'low',
  'info',
  'chart-1',
  'chart-2',
  'chart-3',
  'chart-4',
  'chart-7',
  'panel-medium-text',
  'panel-warning-text',
];
/**
 * Round 21 (UIG1, SPEC 4.8): the fact words (a severity, an outcome, a pending disposition, an
 * urgency or a risk band in its axis colour, with no chip behind it). Inside a panel each is
 * measured on the panel, its hovered and selected washes and the Case Manager queue's row
 * grounds; outside, the `-text` step on the canvas, a card and a popover (the case hover card).
 */
export const FACT_WORD_AXES = ['critical', 'high', 'medium', 'low', 'info', 'warning'];
/**
 * Round 21 (UIG1-D9): the queue row's left rail for an open Critical or High case nobody has
 * responded to, a 3px fill measured at 3:1 on the panel and every queue row ground.
 */
export const QUEUE_RAIL_AXES = ['critical', 'high'];
/**
 * The queue's row grounds over the panel (`CaseManager.tsx` QueueRow): hovered
 * (`hover:bg-muted/70`, the panel's muted inside a panel), open (`bg-primary/[0.09]`, dark
 * `0.12`), selected (`bg-primary/[0.04]`, dark `0.06`) and selected while hovered (`0.06`).
 */
export const QUEUE_ROW_GROUNDS = {
  hovered: { token: '--panel-muted', light: 0.7, dark: 0.7 },
  open: { token: '--primary', light: 0.09, dark: 0.12 },
  selected: { token: '--primary', light: 0.04, dark: 0.06 },
  'selected hovered': { token: '--primary', light: 0.06, dark: 0.06 },
};

/** The panel's muted step against the panel (the canvas's own muted step is 1.07:1). */
export const PANEL_MUTED_SEPARATION = 1.07;
/** The in-panel hover (and the selected wash) against the panel. */
export const PANEL_HOVER_SEPARATION = 1.1;
/** One notch between neighbouring in-panel states: muted → hover → selected. */
export const PANEL_STEP_SEPARATION = 1.03;
/** The KPI tiles' hover wash: `hover:bg-accent/30` (KpiTile). */
export const KPI_HOVER_WASH_ALPHA = 0.3;

/** The rule that holds the sign-in page's identity canvas tokens (bar 5). */
export const SIGN_IN_SCOPE = '.login-auth-canvas';
/** The sign-in page's text tokens (bar 5: AA normal text). */
export const SIGN_IN_TEXT_AXES = ['--foreground', '--muted-foreground', '--login-text-subtle', '--critical-text'];
/** The surfaces that text sits on: the slab (`--background`) and the canvas around it. */
export const SIGN_IN_SURFACES = [
  { name: 'slab', token: '--background' },
  { name: 'canvas', token: '--canvas' },
];
/** The sign-in page's control edges and ring (bar 5: WCAG 1.4.11). */
export const SIGN_IN_NON_TEXT_AXES = [
  { name: 'input on canvas (sign-in)', fg: '--input', bg: '--canvas' },
  { name: 'input on background (sign-in field fill)', fg: '--input', bg: '--background' },
  { name: 'ring on canvas (sign-in)', fg: '--ring', bg: '--canvas' },
  { name: 'ring on background (sign-in slab)', fg: '--ring', bg: '--background' },
];

/**
 * Round 17 review: the case's side sheets (the Summary's Decision record, the build story,
 * the review) draw their text flat on the sheet's own surface, `--card`, with no tinted
 * card or badge behind it. Each text token they use is measured there (AA normal text).
 */
export const SHEET_TEXT_AXES = ['--foreground', '--muted-foreground', '--warning-text'];

/**
 * Bar 7: the highlighted row's leading rule (`menuHighlight`) against the two colours it
 * touches, the highlighted row's wash (`--accent`) and the popover (WCAG 1.4.11, 3:1).
 */
export const MENU_HIGHLIGHT_AXES = [
  { name: 'ring on accent (highlighted menu row rule)', fg: '--ring', bg: '--accent' },
  { name: 'ring on popover (highlighted menu row rule)', fg: '--ring', bg: '--popover' },
];

/** The ink a selected surface raises its muted text to (bar 6: AA normal text). */
export const SELECTED_TEXT_AXES = ['--foreground'];
/**
 * Round 20 (CHATUI 6.3): text pairs the chat page draws that no other bar measures: the
 * run log's data tokens (name and value on `--muted` over the canvas), the process line's
 * figures and the offline line on the canvas, the active history row's time on `--accent`,
 * the Kind cell's Event and Undeclared words and the Records by kind entries on the
 * block's panel, a case link on the panel, the filled control chip, and the neutral
 * notice's text on muted at 60% over the canvas.
 */
export const CHAT_TEXT_AXES = [
  { name: 'muted-foreground on muted (chat data token name)', fg: '--muted-foreground', bg: '--muted' },
  { name: 'foreground on muted (chat data token value)', fg: '--foreground', bg: '--muted' },
  { name: 'muted-foreground on background (chat process line figures, offline line)', fg: '--muted-foreground', bg: '--background' },
  { name: 'muted-foreground on accent (chat active history row time)', fg: '--muted-foreground', bg: '--accent' },
  { name: 'muted-foreground on panel (chat Kind cell, Records by kind)', fg: '--muted-foreground', bg: '--panel' },
  { name: 'foreground on panel (chat Kind cell Alert)', fg: '--foreground', bg: '--panel' },
  { name: 'primary on panel (chat case link)', fg: '--primary', bg: '--panel' },
  { name: 'secondary-foreground on muted (chat control chip)', fg: '--secondary-foreground', bg: '--muted' },
  { name: 'foreground on muted at 60% (chat neutral notice)', fg: '--foreground', bg: '--muted', alpha: 0.6 },
  { name: 'muted-foreground on muted at 60% (chat neutral notice)', fg: '--muted-foreground', bg: '--muted', alpha: 0.6 },
];

/** The selected fills that ink is measured on: the canvas's and the grouped panel's. */
export const SELECTED_FILLS = ['--accent', '--panel-accent'];

/**
 * The sign-in page's tokens in one theme: the theme map with the identity canvas block
 * laid over it (and, in dark, the `.dark` canvas block over that), as the cascade does.
 * A missing block yields the theme map unchanged, so every pair is still measured.
 */
function signInTokens(theme, map) {
  const css = fs.readFileSync(THEME_CSS_PATH, 'utf8');
  const out = new Map(map);
  for (const [k, v] of ruleTokens(css, SIGN_IN_SCOPE)) out.set(k, v);
  if (theme === 'dark') for (const [k, v] of ruleTokens(css, `.dark ${SIGN_IN_SCOPE}`)) out.set(k, v);
  return out;
}

/** Alpha-composite a foreground wash over an opaque card (sRGB CSS compositing). */
function composite(fg, bg, alpha) {
  return fg.map((channel, i) => channel * alpha + bg[i] * (1 - alpha));
}

function push(results, theme, name, kind, bar, fg, bg) {
  if (!fg || !bg) {
    // A required contrast pair that does not resolve is itself a failure (the token
    // drifted / became a non-color) — surface it, never silently skip.
    results.push({ theme, name, kind, bar, ratio: null, pass: false });
    return;
  }
  const ratio = contrastRatio(fg, bg);
  results.push({ theme, name, kind, bar, ratio: Math.round(ratio * 100) / 100, pass: ratio >= bar });
}

/**
 * @returns {{ ok: boolean, results: {theme, name, kind, bar, ratio, pass}[] }}
 */
export function checkContrast() {
  const { light, dark } = parseThemeCss();
  const themes = [
    ['light', light],
    ['dark', dark],
  ];
  const results = [];
  for (const [theme, map] of themes) {
    const card = resolveTokenRgb('--card', map);
    // Bar 1 — standalone text on the actual theme card.
    for (const t of TEXT_AXES) {
      push(results, theme, `${t.slice(2)} (text)`, 'text', AA_TEXT, resolveTokenRgb(t, map), card);
    }
    // Bar 1 (cont.) — the real Badge/Alert wash, not an idealised white paper.
    for (const axis of TEXT_WASH_AXES) {
      const fill = resolveTokenRgb(`--${axis}`, map);
      const wash = fill && card ? composite(fill, card, TEXT_WASH_ALPHA) : null;
      push(
        results,
        theme,
        `${axis}-text on ${axis}/10 wash`,
        'text-wash',
        AA_TEXT,
        resolveTokenRgb(`--${axis}-text`, map),
        wash,
      );
    }
    // Bar 2 — on-fill `-foreground` on the fill.
    for (const { axis, bar } of ON_FILL_AXES) {
      push(
        results,
        theme,
        `${axis}-foreground on ${axis}`,
        'on-fill',
        bar,
        resolveTokenRgb(`--${axis}-foreground`, map),
        resolveTokenRgb(`--${axis}`, map),
      );
    }
    // Bar 3 — non-text graphical/UI axes.
    for (const { name, fg, bg } of NON_TEXT_AXES) {
      push(results, theme, name, 'nontext', AA_NONTEXT, resolveTokenRgb(fg, map), resolveTokenRgb(bg, map));
    }
    // Bar 3 (cont.) — semantic base fills as a graphic on the card (WCAG 1.4.11).
    for (const axis of SEMANTIC_FILL_AXES) {
      push(
        results,
        theme,
        `${axis} fill on card`,
        'nontext',
        AA_NONTEXT,
        resolveTokenRgb(`--${axis}`, map),
        resolveTokenRgb('--card', map),
      );
    }
    // Bar 4 — grouped panels (`.surface-panel`).
    const panel = resolveTokenRgb('--panel', map);
    const panelHover = resolveTokenRgb('--panel-hover', map);
    const panelMuted = resolveTokenRgb('--panel-muted', map);
    const panelAccent = resolveTokenRgb('--panel-accent', map);
    const canvas = resolveTokenRgb('--canvas', map);
    for (const t of PANEL_TEXT_AXES) {
      push(results, theme, `${t.slice(2)} on panel`, 'panel-text', AA_TEXT, resolveTokenRgb(t, map), panel);
      push(results, theme, `${t.slice(2)} on panel-hover`, 'panel-text', AA_TEXT, resolveTokenRgb(t, map), panelHover);
    }
    for (const t of PANEL_MUTED_TEXT_AXES) {
      push(results, theme, `${t.slice(2)} on panel-muted`, 'panel-text', AA_TEXT, resolveTokenRgb(t, map), panelMuted);
    }
    push(results, theme, 'foreground on panel-accent', 'panel-text', AA_TEXT, resolveTokenRgb('--foreground', map), panelAccent);
    for (const axis of TEXT_WASH_AXES) {
      const fill = resolveTokenRgb(`--${axis}`, map);
      const text = resolveTokenRgb(`--panel-${axis}-text`, map);
      for (const [surface, ground] of [
        ['panel', panel],
        ['panel-hover', panelHover],
      ]) {
        const wash = fill && ground ? composite(fill, ground, TEXT_WASH_ALPHA) : null;
        push(
          results,
          theme,
          `panel-${axis}-text on ${axis}/10 wash over ${surface}`,
          'panel-text-wash',
          AA_TEXT,
          text,
          wash,
        );
      }
    }
    // Round 19: the severity word on a hovered row and on the selected wash (bar 4).
    for (const axis of SEVERITY_WORD_AXES) {
      const word = resolveTokenRgb(`--panel-${axis}-text`, map);
      push(results, theme, `panel-${axis}-text (severity word) on panel-hover`, 'severity-word', AA_TEXT, word, panelHover);
      push(results, theme, `panel-${axis}-text (severity word) on panel-accent`, 'severity-word', AA_TEXT, word, panelAccent);
    }
    // Round 17: the provenance icon tags on the case Summary's panels (bar 4, 3:1).
    for (const t of PANEL_ICON_AXES) {
      push(results, theme, `${t.slice(2)} icon on panel`, 'panel-nontext', AA_NONTEXT, resolveTokenRgb(t, map), panel);
      push(results, theme, `${t.slice(2)} icon on panel-hover`, 'panel-nontext', AA_NONTEXT, resolveTokenRgb(t, map), panelHover);
    }
    // The panel's structural line: its `--input` / `--border-strong` (and increased
    // contrast's `--border`) against the panel, and its edge against the canvas.
    const structural = resolveTokenRgb('--panel-border-strong', map);
    push(results, theme, 'panel-border-strong (input) on panel', 'panel-nontext', AA_NONTEXT, structural, panel);
    push(results, theme, 'panel-border-strong (edge) on canvas', 'panel-nontext', AA_NONTEXT, structural, canvas);
    // Round 18: the case Summary's graphics. Every track (the gate meter, the risk bar, the
    // SLA clocks, the case clock, the Scope bars) is the muted fill with a 1px structural
    // outline, and a runbook step not yet done is that outline alone, so the outline that
    // bounds the object reads at 3:1 against the panel around it (WCAG 1.4.11; the muted
    // fill inside is part of the object, never its only edge). The chain's unlit rail is
    // the same structural step, filled.
    push(results, theme, 'panel-border-strong (Summary track outline) on panel', 'panel-nontext', AA_NONTEXT, structural, panel);
    for (const axis of SUMMARY_FILL_AXES) {
      push(results, theme, `${axis} fill (Summary graphic) on panel`, 'panel-nontext', AA_NONTEXT, resolveTokenRgb(`--${axis}`, map), panel);
    }
    const separations = [
      ['panel vs canvas', PANEL_SEPARATION, panel, canvas],
      ['panel vs background (case pane)', PANEL_SEPARATION, panel, resolveTokenRgb('--background', map)],
      ['panel-muted vs panel', PANEL_MUTED_SEPARATION, panelMuted, panel],
      ['panel-hover vs panel', PANEL_HOVER_SEPARATION, panelHover, panel],
      ['panel-hover vs panel-muted', PANEL_STEP_SEPARATION, panelHover, panelMuted],
      ['panel-accent vs panel', PANEL_HOVER_SEPARATION, panelAccent, panel],
      ['panel-accent vs panel-hover', PANEL_STEP_SEPARATION, panelAccent, panelHover],
    ];
    for (const [name, bar, a, b] of separations) push(results, theme, name, 'separation', bar, a, b);
    // The KPI hover wash, never weaker inside a panel than over the canvas.
    const accent = resolveTokenRgb('--accent', map);
    const onCanvas =
      accent && canvas ? contrastRatio(composite(accent, canvas, KPI_HOVER_WASH_ALPHA), canvas) : null;
    push(
      results,
      theme,
      'panel-accent/30 over panel (KPI hover)',
      'separation',
      onCanvas == null ? Infinity : Math.floor(onCanvas * 100) / 100,
      panelAccent && panel ? composite(panelAccent, panel, KPI_HOVER_WASH_ALPHA) : null,
      panel,
    );
    // Bar 5: the sign-in page, its identity canvas laid over the theme.
    const signIn = signInTokens(theme, map);
    for (const t of SIGN_IN_TEXT_AXES) {
      for (const surface of SIGN_IN_SURFACES) {
        push(
          results,
          theme,
          `${t.slice(2)} on ${surface.name} (sign-in)`,
          'sign-in-text',
          AA_TEXT,
          resolveTokenRgb(t, signIn),
          resolveTokenRgb(surface.token, signIn),
        );
      }
    }
    for (const { name, fg, bg } of SIGN_IN_NON_TEXT_AXES) {
      push(results, theme, name, 'sign-in-nontext', AA_NONTEXT, resolveTokenRgb(fg, signIn), resolveTokenRgb(bg, signIn));
    }
    // The case's side sheets: flat text on the sheet's surface (`--card`).
    for (const t of SHEET_TEXT_AXES) {
      push(results, theme, `${t.slice(2)} on card (case side sheet)`, 'sheet-text', AA_TEXT, resolveTokenRgb(t, map), resolveTokenRgb('--card', map));
    }
    // Bar 6: the ink a selected tab or pressed tile raises its muted text to.
    for (const t of SELECTED_TEXT_AXES) {
      for (const fill of SELECTED_FILLS) {
        push(
          results,
          theme,
          `${t.slice(2)} on ${fill.slice(2)} (selected fill)`,
          'selected-text',
          AA_TEXT,
          resolveTokenRgb(t, map),
          resolveTokenRgb(fill, map),
        );
      }
    }
    // Bar 7: the highlighted menu row's leading rule.
    for (const { name, fg, bg } of MENU_HIGHLIGHT_AXES) {
      push(results, theme, name, 'menu-highlight', AA_NONTEXT, resolveTokenRgb(fg, map), resolveTokenRgb(bg, map));
    }
    // Bar 8 (Round 20 CHATUI 6.3): the chat page's pairs.
    for (const { name, fg, bg, alpha } of CHAT_TEXT_AXES) {
      const base = resolveTokenRgb(bg, map);
      const canvas = resolveTokenRgb('--background', map);
      // A translucent fill (the neutral notice's muted at 60%) is composited on the canvas.
      const fill = alpha && base && canvas ? composite(base, canvas, alpha) : base;
      push(results, theme, name, 'chat-text', AA_TEXT, resolveTokenRgb(fg, map), fill);
    }
    // Bar 9 (Round 21 UIG1, SPEC 4.8): the fact words on every ground they sit on, and the
    // queue rail on the panel and every queue row ground.
    const rowGrounds = Object.entries(QUEUE_ROW_GROUNDS).map(([name, g]) => {
      const fill = resolveTokenRgb(g.token, map);
      return [`queue ${name} row`, fill && panel ? composite(fill, panel, g[theme]) : null];
    });
    for (const axis of FACT_WORD_AXES) {
      const panelWord = resolveTokenRgb(`--panel-${axis}-text`, map);
      for (const [ground, bg] of [['panel', panel], ['panel-hover', panelHover], ['panel-accent', panelAccent], ...rowGrounds]) {
        push(results, theme, `panel-${axis}-text (fact word) on ${ground}`, 'fact-word', AA_TEXT, panelWord, bg);
      }
      const word = resolveTokenRgb(`--${axis}-text`, map);
      for (const t of ['--background', '--card', '--popover']) {
        push(results, theme, `${axis}-text (fact word) on ${t.slice(2)}`, 'fact-word', AA_TEXT, word, resolveTokenRgb(t, map));
      }
    }
    for (const axis of QUEUE_RAIL_AXES) {
      const rail = resolveTokenRgb(`--${axis}`, map);
      for (const [ground, bg] of [['panel', panel], ...rowGrounds]) {
        push(results, theme, `${axis} rail (queue) on ${ground}`, 'queue-rail', AA_NONTEXT, rail, bg);
      }
    }
  }
  return { ok: results.every((r) => r.pass), results };
}

function main() {
  const { ok, results } = checkContrast();
  const failures = results.filter((r) => !r.pass);
  if (ok) {
    console.log(`✓ contrast: all ${results.length} semantic axes clear their WCAG bar in both themes.`);
    process.exit(0);
  }
  console.error(`✗ contrast: ${failures.length} axis/axes below the WCAG bar:`);
  for (const r of failures) {
    const got = r.ratio == null ? 'unresolved' : `${r.ratio}:1`;
    console.error(`   [${r.theme}] ${r.name} — need ≥${r.bar}:1 (${r.kind}), got ${got}`);
  }
  process.exit(1);
}

if (import.meta.url === `file://${process.argv[1]}`) main();
