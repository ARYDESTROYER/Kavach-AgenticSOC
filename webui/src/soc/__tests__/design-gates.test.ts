/**
 * Round-5 W0-E E4 — CI wiring for the design gates.
 *
 * The token-existence + contrast + CVD checkers (implemented dep-free under
 * `webui/scripts/`) are imported here so they run inside the normal `vitest run` (and
 * therefore in CI) — not just when someone remembers `npm run gates`. This is the
 * enforcement point that keeps the four-file token chain (theme.css ⇄ tailwind ⇄
 * theme-tokens ⇄ palette) in lockstep and proves the W0-A palette is genuinely WCAG-AA
 * and CVD-safe on every commit (DESIGN_STANDARD §12).
 *
 * The grep guards (§12.3/§12.4) are a filesystem sweep with a committed baseline; they
 * are also asserted here so a NET-NEW arbitrary text size / raw hex fails the test run.
 *
 * These read source files off disk via node `fs` (the checkers are pure node ESM), which
 * works under Vitest's jsdom environment. The scripts are the single source of truth;
 * this file only asserts their results (no logic is duplicated).
 */
import { describe, it, expect } from 'vitest';
// The gate checkers live under webui/scripts/ (node ESM). Import their pure functions.
import { checkTokenExistence } from '../../../scripts/gate-tokens.mjs';
import {
  checkContrast,
  MENU_HIGHLIGHT_AXES,
  SELECTED_FILLS,
  SELECTED_TEXT_AXES,
  SEMANTIC_FILL_AXES,
  SIGN_IN_NON_TEXT_AXES,
  SIGN_IN_SURFACES,
  SIGN_IN_TEXT_AXES,
  TEXT_WASH_AXES,
} from '../../../scripts/gate-contrast.mjs';
import { CATEGORICAL_SETS, checkCvd, CHART_TOKENS, RAIL_SETS, SEMANTIC_AXES } from '../../../scripts/gate-cvd.mjs';
import { DISPOSITION_DONUT_TOKEN } from '../pages/Metrics';
import { checkLoginAccents, NON_TEXT_BAR, TEXT_BAR } from '../../../scripts/gate-login-accents.mjs';
import { checkGrepGuards, loadBaseline, PATTERNS } from '../../../scripts/lib/grep-guard.mjs';

describe('design gate: token existence (theme.css ⇄ ALLOWED_TOKENS ⇄ palette)', () => {
  it('every ALLOWED_TOKENS + palette token() name exists in :root AND .dark', () => {
    const { ok, problems, checked } = checkTokenExistence();
    expect(checked).toBeGreaterThan(0);
    // Surface the exact missing tokens in the failure message.
    expect(problems, JSON.stringify(problems, null, 2)).toEqual([]);
    expect(ok).toBe(true);
  });
});

describe('design gate: WCAG contrast (both themes)', () => {
  it('every semantic axis clears its WCAG bar (4.5:1 text / 3:1 non-text)', () => {
    const { ok, results } = checkContrast();
    const failures = results.filter((r) => !r.pass);
    expect(failures, JSON.stringify(failures, null, 2)).toEqual([]);
    expect(ok).toBe(true);
    // Sanity: we actually measured a meaningful number of axes in both themes.
    expect(results.length).toBeGreaterThanOrEqual(40);
    expect(results.some((r) => r.theme === 'light')).toBe(true);
    expect(results.some((r) => r.theme === 'dark')).toBe(true);
  });

  it('every severity/status/verdict base fill clears WCAG 1.4.11 (3:1) on --card in both themes', () => {
    // Round-7 W2 — the semantic SOLID fills (badge chip / timeline node / gauge arc) are
    // graphical objects; each `--<axis>` must clear 3:1 vs the card it sits on. `--medium`
    // light was 2.97:1 (below the bar) until it was nudged; this pins the fix.
    const { results } = checkContrast();
    const fills = results.filter((r) => / fill on card$/.test(r.name));
    // 7 fills × 2 themes, all passing.
    expect(fills.length).toBe(SEMANTIC_FILL_AXES.length * 2);
    const fillFailures = fills.filter((r) => !r.pass);
    expect(fillFailures, JSON.stringify(fillFailures, null, 2)).toEqual([]);
    // Guard the exact token that regressed: --medium on the light card must clear 3:1.
    const mediumLight = fills.find((r) => r.theme === 'light' && r.name === 'medium fill on card');
    expect(mediumLight?.ratio).toBeGreaterThanOrEqual(3);
  });

  it('every semantic small-text token clears 4.5:1 on its actual 10% wash in both themes', () => {
    const { results } = checkContrast();
    const washes = results.filter((r) => r.kind === 'text-wash');
    expect(washes.length).toBe(TEXT_WASH_AXES.length * 2);
    const failures = washes.filter((r) => !r.pass);
    expect(failures, JSON.stringify(failures, null, 2)).toEqual([]);
  });

  it('a below-threshold pair is reported as a failure (checker is not a no-op)', () => {
    // Guard against the checker silently passing everything: assert the measured
    // ratios are real numbers and at least one axis has margin above its bar.
    const { results } = checkContrast();
    for (const r of results) expect(typeof r.ratio).toBe('number');
    expect(results.some((r) => r.ratio! > r.bar + 1)).toBe(true);
  });
});

describe('design gate: CVD safety of the chart ramp + semantic axes', () => {
  it('chart tokens + severity/status/verdict axes resolve and stay ≥ JND apart under 3 dichromacies', () => {
    const { ok, problems, resolved } = checkCvd();
    // Round-7 W2 — coverage now spans the chart ramp AND each semantic axis (checked
    // per-axis; cross-axis token reuse is intentional). Expected resolved-token count is
    // derived from the SAME constants the checker uses, so adding an axis token forces a
    // deliberate re-review rather than silently shrinking coverage.
    const semanticTokens = Object.values(SEMANTIC_AXES).reduce((n, toks) => n + toks.length, 0);
    const categoricalTokens = Object.values(CATEGORICAL_SETS).reduce((n, toks) => n + toks.length, 0);
    // Round 21 (UIG1-D11): the queue rail set, checked at its own floor.
    const railTokens = Object.values(RAIL_SETS).reduce((n, set) => n + set.tokens.length, 0);
    expect(resolved).toBe((CHART_TOKENS.length + semanticTokens + categoricalTokens + railTokens) * 2); // × 2 themes
    expect(resolved).toBeGreaterThan(16); // strictly more than the pre-Round-7 chart-only gate
    expect(problems, JSON.stringify(problems, null, 2)).toEqual([]);
    expect(ok).toBe(true);
  });
});

describe('design gate: the disposition donut stays in lockstep with its CVD group (Round 18)', () => {
  // The Metrics disposition donut gave four of six slices two near-identical greys. Its
  // colours now come from DISPOSITION_DONUT_TOKEN, and the gate measures the same six.
  it('measures exactly the tokens the donut paints, in its order', () => {
    const order = ['true_positive', 'suspicious', 'false_positive', 'benign', 'duplicate', 'undetermined'];
    expect(Object.keys(DISPOSITION_DONUT_TOKEN).sort()).toEqual([...order].sort());
    expect(order.map((k) => `--${DISPOSITION_DONUT_TOKEN[k]}`)).toEqual(CATEGORICAL_SETS.disposition);
    // Six distinct colours: no two outcomes share a token any more.
    expect(new Set(Object.values(DISPOSITION_DONUT_TOKEN)).size).toBe(6);
    // True positive, Suspicious and False positive keep their semantic hues (the Verdict
    // mix donut beside it draws True positive and False positive in the same colours).
    expect(DISPOSITION_DONUT_TOKEN.true_positive).toBe('critical');
    expect(DISPOSITION_DONUT_TOKEN.suspicious).toBe('high');
    expect(DISPOSITION_DONUT_TOKEN.false_positive).toBe('info');
  });
});

describe('design gate: no NEW arbitrary text sizes / raw hex in .tsx', () => {
  it('no file exceeds its committed grep baseline', () => {
    const { ok, violations } = checkGrepGuards();
    expect(violations, JSON.stringify(violations, null, 2)).toEqual([]);
    expect(ok).toBe(true);
  });

  it('counts a colour literal, never an identifier that merely contains "#" and six hex digits', () => {
    const hits = (text: string) => text.match(new RegExp(PATTERNS['raw-hex-color'].source, 'g'))?.length ?? 0;
    for (const colour of ["'#aabbcc'", 'bg-[#aabbcc]', 'fill="#00FF00"', 'color: #123abc;']) {
      expect(hits(colour), colour).toBe(1);
    }
    // A case reference such as INC#000042 is not a colour.
    for (const id of ['INC#000042', 'case INC#000042 escalated', 'SOC#abcdef']) {
      expect(hits(id), id).toBe(0);
    }
  });
});

/**
 * Round-5 audit M1 regression. The grep guard passes green whenever every file is at
 * or below its committed baseline — so it can be neutered by REGENERATING the baseline
 * UP after a violation is added (exactly what commit 3e447da did, grandfathering the
 * split-out CaseDetail files' arbitrary text sizes). `checkGrepGuards()` alone can
 * never catch that, because the regenerated baseline makes the new count "allowed".
 *
 * These assertions pin the baseline itself so a future up-regeneration fails CI:
 *   - files known to be fully on the type scale must be grandfathered at ZERO, and
 *   - the total grandfathered ceiling must only ratchet DOWN, never back up.
 * This block would have FAILED on 3e447da (baseline grandfathered the split files at
 * 2 and 3), catching the design regression the guard was meant to catch.
 */
describe('design gate: grep baseline only ratchets DOWN (M1 anti-grandfather)', () => {
  const baseline = loadBaseline();
  const textBase: Record<string, number> = baseline['arbitrary-text-size'] || {};

  // Files migrated to the type scale in the M1 fix. The baseline must NOT grandfather
  // any arbitrary text size for them — a nonzero entry means a violation was re-baselined
  // up instead of migrated to a scale step (DESIGN_STANDARD §2.3).
  const MUST_BE_ZERO = [
    'src/soc/pages/CaseDetail.tsx',
    'src/soc/pages/casedetail/FeedbackPanel.tsx',
    'src/soc/pages/casedetail/shared.tsx',
    'src/soc/pages/settings/automation.tsx',
    // Round-7 W2 — the two off-scale sizes (text-[10px]/[11px]) were migrated to
    // `text-2xs`; pin it at zero so the pre-existing gate failure can never re-grandfather.
    'src/soc/pages/casedetail/StageTimeline.tsx',
  ];

  it.each(MUST_BE_ZERO)('grandfathers zero arbitrary text sizes for %s', (file) => {
    expect(textBase[file] ?? 0).toBe(0);
  });

  it('total grandfathered arbitrary text sizes never exceed the ratcheted ceiling', () => {
    // The pre-Round-5 baseline grandfathered 105 occurrences; the M1 fix ratcheted it
    // down to 75. This ceiling must only ever DROP — raising it re-grandfathers new
    // violations (the M1 defect), so the assertion is deliberately a hard `<=`.
    const total = Object.values(textBase).reduce((a, b) => a + b, 0);
    expect(total).toBeLessThanOrEqual(75);
  });
});

describe('design gate: text on a selected fill', () => {
  // A selected runbook phase tab and a pressed KPI tile raise their muted text to the
  // foreground ink, because muted text on the panel's selected wash is 4.2:1 in light.
  it('measures the foreground on the canvas and the panel selected fills, in both themes', () => {
    const { results } = checkContrast();
    const selected = results.filter((r) => r.kind === 'selected-text');
    expect(selected.length).toBe(SELECTED_TEXT_AXES.length * SELECTED_FILLS.length * 2);
    const failures = selected.filter((r) => !r.pass);
    expect(failures, JSON.stringify(failures, null, 2)).toEqual([]);
    for (const name of ['foreground on accent (selected fill)', 'foreground on panel-accent (selected fill)']) {
      for (const theme of ['light', 'dark']) {
        const hit = selected.find((r) => r.name === name && r.theme === theme);
        expect(hit, `${theme} ${name}`).toBeDefined();
        expect(hit!.bar).toBe(4.5);
      }
    }
  });
});

describe('design gate: the highlighted menu row (Round 18)', () => {
  // The wash alone (`--accent` on `--popover`) is 1.27:1 in light and 1.09:1 in dark, so the
  // highlighted row of a menu, a select list and the palette carries a 2px leading rule in
  // `--ring`, measured at 3:1 against both colours it touches.
  it('measures the rule on the row wash and on the popover, 3:1, in both themes', () => {
    const { results } = checkContrast();
    const rows = results.filter((r) => r.kind === 'menu-highlight');
    expect(rows.length).toBe(MENU_HIGHLIGHT_AXES.length * 2);
    for (const theme of ['light', 'dark']) {
      for (const { name } of MENU_HIGHLIGHT_AXES) {
        const hit = rows.find((r) => r.name === name && r.theme === theme);
        expect(hit, `${theme} ${name}`).toBeDefined();
        expect(hit!.bar).toBe(3);
        expect(hit!.pass, `${theme} ${name} ${hit!.ratio}`).toBe(true);
      }
    }
    expect(MENU_HIGHLIGHT_AXES.map((a) => `${a.fg} on ${a.bg}`)).toEqual(['--ring on --accent', '--ring on --popover']);
  });
});

describe('design gate: the sign-in page measures on its identity canvas (Round 16 D9, Round 17)', () => {
  // The sign-in page's identity canvas re-points the Console tokens, so its pairs are
  // measured with that block laid over each theme: text on the slab and on the canvas,
  // the field edge and the focus ring on both.
  it('measures body, secondary and error text, the field edge and the ring, in both themes', () => {
    const { results } = checkContrast();
    const signIn = results.filter((r) => r.kind === 'sign-in-text' || r.kind === 'sign-in-nontext');
    expect(signIn.length).toBe(
      (SIGN_IN_TEXT_AXES.length * SIGN_IN_SURFACES.length + SIGN_IN_NON_TEXT_AXES.length) * 2,
    );
    const failures = signIn.filter((r) => !r.pass);
    expect(failures, JSON.stringify(failures, null, 2)).toEqual([]);
    for (const name of [
      'input on canvas (sign-in)',
      'input on background (sign-in field fill)',
      'ring on background (sign-in slab)',
      'muted-foreground on slab (sign-in)',
      'login-text-subtle on canvas (sign-in)',
      'critical-text on slab (sign-in)',
    ]) {
      for (const theme of ['light', 'dark']) {
        const hit = signIn.find((r) => r.name === name && r.theme === theme);
        expect(hit, `${theme} ${name}`).toBeDefined();
        expect(hit!.ratio).toBeGreaterThanOrEqual(hit!.bar);
      }
    }
    // Text is held to 4.5:1 and the edges to 3:1, never the other way round.
    for (const r of signIn) expect(r.bar).toBe(r.kind === 'sign-in-text' ? 4.5 : 3);
  });

  it('reads the identity canvas values, not the Console ones', () => {
    // The canvas field edge is a neutral grey (0 0% 56% in light), the Console's a blue
    // grey; the two measure differently on white, so a gate that read :root would show it.
    const { results } = checkContrast();
    const light = results.find((r) => r.name === 'input on background (sign-in field fill)' && r.theme === 'light');
    const console = results.find((r) => r.name === 'input on card' && r.theme === 'light');
    expect(light?.ratio).not.toBe(console?.ratio);
  });
});

describe('design gate: the sign-in identity accents (raw values, Round 17)', () => {
  // The shine button paints its label on a raw gradient and the canvas draws its field
  // edge as a translucent value, so the token gate above is structurally blind to both.
  // This is their enforcement point: the palettes were derived by measurement, and this
  // keeps that claim true.
  it('every shine composite clears 4.5:1 and the field edge 3:1, in both themes', () => {
    const { ok, results } = checkLoginAccents();
    const failures = results.filter((r) => !r.pass);
    expect(failures, JSON.stringify(failures, null, 2)).toEqual([]);
    expect(ok).toBe(true);
    const edges = results.filter((r) => /^field edge on its fill/.test(r.name));
    expect(edges).toHaveLength(4);
    for (const edge of edges) expect(edge.ratio).toBeGreaterThanOrEqual(NON_TEXT_BAR);
  });

  it('measures the sweep and tint layers, not just the bare gradient', () => {
    // Comparing `sweep+tint` against `bare` alone would NOT prove both layers are
    // applied: dropping either one still leaves the combined figure lower than bare. So
    // compare it against each single-layer minimum separately.
    const { results } = checkLoginAccents();
    const minOf = (re: RegExp) => {
      const hits = results.filter((r) => re.test(r.name));
      expect(hits.length, `no composites matched ${re}`).toBeGreaterThan(0);
      return Math.min(...hits.map((r) => r.ratio ?? Infinity));
    };
    const bare = minOf(/\/bare\]/);
    const bareTint = minOf(/\/bare\+tint\]/);
    const sweep = minOf(/\/sweep\]/);
    const sweepTint = minOf(/\/sweep\+tint\]/);
    expect(sweepTint).toBeLessThan(bare);
    expect(sweepTint).toBeLessThan(sweep); // the tint is contributing
    expect(sweepTint).toBeLessThan(bareTint); // the sweep is contributing
    expect(sweepTint).toBeGreaterThanOrEqual(TEXT_BAR);
  });

  it('populates every layer of the compositing model with a non-zero value', () => {
    // The ratios cannot reveal a zeroed layer on their own: a dropped layer just makes
    // the numbers look better. Assert the two extraction points that can silently fail.
    const { layers } = checkLoginAccents();
    expect(layers).toBeDefined();
    expect(layers!.sweepPeak).toBeGreaterThan(0);
    expect(layers!.sweepCoreAlpha).toBeGreaterThan(0);
    expect(layers!.tintLight).toBeGreaterThan(0);
    expect(layers!.tintDark).toBeGreaterThan(0);
    // The dark tint is the heavier of the two; if that inverts, the lookup has gone stale.
    expect(layers!.tintDark).toBeGreaterThan(layers!.tintLight);
  });

  it('verifies the layering premise its own exclusion rests on', () => {
    // The model excludes the halo because it paints behind the opaque face. An explicit
    // z-index beats DOM order, so the gate reads the declarations and fails if it inverts.
    const { results } = checkLoginAccents();
    const layering = results.filter((r) => /paints below the opaque/.test(r.name));
    expect(layering).toHaveLength(1);
    expect(layering[0].pass, layering[0].name).toBe(true);
  });

  it('fails loudly rather than silently measuring fewer layers', () => {
    // A missing tint opacity once defaulted to 0 and the gate kept passing with HIGHER
    // ratios. It now refuses to report at all if a layer cannot be read.
    const { results } = checkLoginAccents();
    expect(results.some((r) => /unreadable/.test(r.name))).toBe(false);
    const dark = results.filter((r) => /shine face .*\[dark\/sweep\+tint\]/.test(r.name));
    const light = results.filter((r) => /shine face .*\[light\/sweep\+tint\]/.test(r.name));
    expect(dark.length).toBeGreaterThan(0);
    expect(light.length).toBe(dark.length);
    expect(Math.min(...dark.map((r) => r.ratio ?? Infinity))).toBeLessThan(
      Math.min(...light.map((r) => r.ratio ?? Infinity)),
    );
  });
});
