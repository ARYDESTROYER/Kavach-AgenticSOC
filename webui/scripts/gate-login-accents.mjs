/**
 * Design gate: the sign-in page's identity accents stay WCAG AA.
 *
 * Round 17 restored the sign-in page's identity canvas and its shine primary button
 * (Round 16 SPEC D9 had retired both, and this gate with them). The shine button paints
 * its label on a raw gradient, and the canvas draws its field edges as translucent
 * `rgb(... / a%)` values, so the token gate (gate 2) cannot see either. This gate
 * re-derives the worst case straight from `theme.css` on every run, so nobody can
 * lighten a stop or an edge back toward the reference values without the build saying so.
 *
 * What it measures, and why each layer is in the model:
 *
 *   SHINE CTA. The label sits above three stacked paints: the face gradient, the sweep
 *   blob and the overlay-blended tint. All three are inside the face's own stacking
 *   context, so the composite under the glyphs is `tint over (sweep over face)`. The
 *   gate walks every face stop, applies the sweep at the peak opacity taken from the
 *   keyframe, then the tint at the opacity declared for each theme, and measures the
 *   result against BOTH label stops (the resting gradient and the flattened hover
 *   white). The halo is excluded deliberately: it renders outside the opaque face and
 *   never reaches the label, which the layering check below verifies from the z-index.
 *
 *   FIELD EDGE. A credential field paints `--login-input-border` over its own fill
 *   (`--login-input`, itself translucent in dark) over the slab. The edge must clear
 *   3:1 against that fill (WCAG 1.4.11), at rest and in the increased-contrast mode.
 *
 * Dependency-free node ESM, same as its sibling gates, so it runs under both
 * `npm run gates` and Vitest. It reads source text only, never app code.
 */
import fs from 'node:fs';
import { THEME_CSS_PATH, hexToRgb, contrastRatio } from './lib/theme-css.mjs';

/** WCAG AA for normal-size text. */
export const TEXT_BAR = 4.5;
/** WCAG 1.4.11 for the parts of a control. */
export const NON_TEXT_BAR = 3;

function readCss() {
  return fs.readFileSync(THEME_CSS_PATH, 'utf8');
}

/** Remove comments so a commented-out declaration can never be read. */
function stripComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

/**
 * Bodies of EVERY rule whose selector matches, concatenated in source order. A selector
 * may legitimately be declared more than once (the identity palette and the accents both
 * open `.login-auth-canvas`), and a gate that only read the first block would silently
 * measure the wrong rule.
 */
function ruleBodies(css, selector) {
  const re = new RegExp(
    `(^|[};])\\s*${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{`,
    'gm',
  );
  const bodies = [];
  let m;
  while ((m = re.exec(css)) !== null) {
    const open = css.indexOf('{', m.index);
    let depth = 0;
    for (let i = open; i < css.length; i += 1) {
      if (css[i] === '{') depth += 1;
      else if (css[i] === '}') {
        depth -= 1;
        if (depth === 0) {
          bodies.push(css.slice(open + 1, i));
          re.lastIndex = i;
          break;
        }
      }
    }
  }
  return bodies;
}

/** All matching rule bodies as one string. */
function ruleBody(css, selector) {
  return ruleBodies(css, selector).join('\n');
}

/** The body of the `@media (prefers-contrast: more)` blocks. */
function increasedContrastBody(css) {
  return ruleBody(css, '@media (prefers-contrast: more)');
}

/** The stylesheet without its at-rule blocks, so a nested override is not read as a base value. */
function topLevel(css) {
  let out = '';
  let depth = 0;
  let skipFrom = -1;
  for (let i = 0; i < css.length; i += 1) {
    const ch = css[i];
    if (depth === 0 && ch === '@' && /^@(media|supports|layer)\b/.test(css.slice(i, i + 9))) {
      skipFrom = i;
    }
    if (ch === '{') depth += 1;
    if (skipFrom < 0) out += ch;
    if (ch === '}') {
      depth -= 1;
      if (depth === 0 && skipFrom >= 0) skipFrom = -1;
    }
  }
  return out;
}

/**
 * The EFFECTIVE value of a custom property declared in `body`: the LAST declaration,
 * as the cascade gives the later one priority within one origin.
 */
function customProperty(body, name) {
  const re = new RegExp(`--${name}\\s*:\\s*([^;]+);`, 'g');
  let last = null;
  let m;
  while ((m = re.exec(stripComments(body))) !== null) last = m[1];
  return last === null ? null : last.trim().replace(/\s+/g, ' ');
}

/**
 * Colour stops of a gradient, as `{ rgb, pos }` where `pos` is the declared percentage
 * as a 0..1 fraction (null when the stop declared no position).
 */
export function gradientStops(value) {
  const stops = [];
  const re = /(#[0-9a-fA-F]{6}|rgb\([^)]*\))\s*(-?[\d.]+)?%?/g;
  let m;
  while ((m = re.exec(value)) !== null) {
    const rgb = m[1].startsWith('#') ? hexToRgb(m[1]) : rgbFunc(m[1]);
    if (!rgb) continue;
    stops.push({
      rgb,
      pos: m[2] === undefined ? null : Number(m[2]) / 100,
      raw: m[1],
    });
  }
  return stops;
}

/** `rgb(r g b / a%)` to [r,g,b] in 0..1, matching `hexToRgb`'s scale. */
function rgbFunc(text) {
  const nums = text.match(/[\d.]+/g);
  if (!nums || nums.length < 3) return null;
  return [Number(nums[0]) / 255, Number(nums[1]) / 255, Number(nums[2]) / 255];
}

/** Alpha of an `rgb(r g b / a%)` value, defaulting to 1. */
function rgbAlpha(text) {
  const m = /\/\s*([\d.]+)%/.exec(text);
  return m ? Number(m[1]) / 100 : 1;
}

/** A colour value (`#hex` or `rgb(... / a%)`) as its colour and alpha. */
function paint(value) {
  if (!value) return null;
  if (value.startsWith('#')) {
    const rgb = hexToRgb(value);
    return rgb ? { rgb, alpha: 1 } : null;
  }
  const rgb = rgbFunc(value);
  return rgb ? { rgb, alpha: rgbAlpha(value) } : null;
}

/** Source-over composite of `top` at `alpha` onto `bottom`. */
export function over(bottom, top, alpha) {
  return bottom.map((b, i) => b * (1 - alpha) + top[i] * alpha);
}

/** CSS `mix-blend-mode: overlay`, per channel, on 0..1 sRGB values. */
export function overlayBlend(bottom, top) {
  return bottom.map((b, i) => (b < 0.5 ? 2 * b * top[i] : 1 - 2 * (1 - b) * (1 - top[i])));
}

/** Linear interpolation across positioned gradient stops. */
export function sampleGradient(stops, t) {
  const positioned = stops.map((s, i) => ({
    ...s,
    pos: s.pos === null ? i / Math.max(1, stops.length - 1) : s.pos,
  }));
  if (t <= positioned[0].pos) return positioned[0].rgb;
  const last = positioned[positioned.length - 1];
  if (t >= last.pos) return last.rgb;
  for (let i = 0; i < positioned.length - 1; i += 1) {
    const a = positioned[i];
    const b = positioned[i + 1];
    if (t >= a.pos && t <= b.pos) {
      const f = b.pos === a.pos ? 0 : (t - a.pos) / (b.pos - a.pos);
      return a.rgb.map((c, k) => c + (b.rgb[k] - c) * f);
    }
  }
  return last.rgb;
}

/**
 * The field edge in one theme: `--login-input-border` over the field fill
 * (`--login-input` over the slab), measured against that fill.
 */
function fieldEdge(name, theme, vars) {
  const slab = paint(vars('login-slab'));
  const fill = paint(vars('login-input'));
  const edge = paint(vars('login-input-border'));
  if (!slab || !fill || !edge) {
    return { name: `${name} unreadable`, theme, bar: NON_TEXT_BAR, ratio: null, pass: false };
  }
  const fillRgb = over(slab.rgb, fill.rgb, fill.alpha);
  const edgeRgb = over(fillRgb, edge.rgb, edge.alpha);
  const ratio = contrastRatio(edgeRgb, fillRgb);
  return { name, theme, bar: NON_TEXT_BAR, ratio: Number(ratio.toFixed(2)), pass: ratio >= NON_TEXT_BAR };
}

export function checkLoginAccents() {
  const css = stripComments(readCss());
  const base = topLevel(css);
  const canvas = ruleBody(base, '.login-auth-canvas');
  const darkCanvas = ruleBody(base, '.dark .login-auth-canvas');
  const results = [];

  // ---- Shine CTA -------------------------------------------------------- //
  const faceValue = customProperty(canvas, 'login-shine-face');
  const labelValue = customProperty(canvas, 'login-shine-label');
  const sweepValue = customProperty(canvas, 'login-shine-sweep');
  const tintValue = customProperty(canvas, 'login-shine-tint');

  if (!faceValue || !labelValue || !sweepValue || !tintValue) {
    return {
      ok: false,
      results: [
        {
          name: 'shine tokens present',
          pass: false,
          detail: 'a --login-shine-* custom property is missing from .login-auth-canvas',
        },
      ],
    };
  }

  const faceStops = gradientStops(faceValue);
  const labelStops = gradientStops(labelValue);
  const tintStops = gradientStops(tintValue);
  const sweepCore = gradientStops(sweepValue)[0];
  const sweepCoreAlpha = rgbAlpha(/rgb\([^)]*\)/.exec(sweepValue)?.[0] ?? '');

  // Peak sweep opacity, straight from the keyframe.
  const keyframes = ruleBody(css, '@keyframes login-shine-sweep');
  const sweepPeak = Math.max(
    ...[...keyframes.matchAll(/opacity:\s*([\d.]+)/g)].map((m) => Number(m[1])),
    0,
  );

  // Tint opacity per theme, straight from the declarations. A missing value is a hard
  // failure, never a silent 0: defaulting would drop the tint layer from the model and
  // quietly report a HIGHER ratio than the browser paints.
  const readOpacity = (selector) => {
    const m = /opacity:\s*([\d.]+)/.exec(ruleBody(base, selector));
    return m ? Number(m[1]) : null;
  };
  const tintLight = readOpacity('.login-auth-canvas .login-shine-button__face::after');
  const tintDark = readOpacity('.dark .login-auth-canvas .login-shine-button__face::after');

  // The model EXCLUDES the halo, on the grounds that it paints behind the opaque face.
  // That is an assumption about z-index, and an explicit z-index wins over document
  // order in both directions, so the gate reads the declarations and checks it.
  const zIndex = (selector) => {
    const m = /(?:^|[;{\s])z-index\s*:\s*(-?\d+)/.exec(ruleBody(base, selector));
    return m ? Number(m[1]) : null;
  };
  const below = zIndex('.login-auth-canvas .login-shine-button::before');
  const above = zIndex('.login-auth-canvas .login-shine-button__face');
  results.push({
    name: `shine halo paints below the opaque face (${below} < ${above})`,
    bar: null,
    ratio: null,
    pass: below !== null && above !== null && below < above,
  });
  if (tintLight === null || tintDark === null || sweepPeak <= 0) {
    return {
      ok: false,
      results: [
        {
          name: 'shine layer opacities unreadable',
          pass: false,
          bar: TEXT_BAR,
          ratio: null,
          detail:
            `tint light=${tintLight}, tint dark=${tintDark}, sweep peak=${sweepPeak}: ` +
            'a layer the label sits on could not be measured, so the result would ' +
            'understate the composite.',
        },
      ],
    };
  }

  // The hover label flattens to solid white, which every state must also clear.
  const labelColours = [...labelStops.map((s) => s.rgb), [1, 1, 1]];

  for (const [theme, tintAlpha] of [
    ['light', tintLight],
    ['dark', tintDark],
  ]) {
    for (const face of faceStops) {
      const layerings = [
        { label: 'bare', rgb: face.rgb },
        { label: 'sweep', rgb: over(face.rgb, sweepCore.rgb, sweepPeak * sweepCoreAlpha) },
      ];
      const composites = [];
      for (const layer of layerings) {
        composites.push({ ...layer });
        for (const tint of tintStops) {
          composites.push({
            label: `${layer.label}+tint`,
            rgb: over(layer.rgb, overlayBlend(layer.rgb, tint.rgb), tintAlpha),
          });
        }
      }
      for (const composite of composites) {
        for (const ink of labelColours) {
          const ratio = contrastRatio(composite.rgb, ink);
          results.push({
            name: `shine face ${face.raw} [${theme}/${composite.label}] vs label`,
            theme,
            bar: TEXT_BAR,
            ratio: Number(ratio.toFixed(2)),
            pass: ratio >= TEXT_BAR,
          });
        }
      }
    }
  }

  // ---- Field edge ------------------------------------------------------- //
  // Dark redeclares only what changes, so its values fall back to the light block's.
  const lightVars = (name) => customProperty(canvas, name);
  const darkVars = (name) => customProperty(darkCanvas, name) ?? customProperty(canvas, name);
  const boosted = increasedContrastBody(css);
  const boostLight = ruleBody(boosted, '.login-auth-canvas');
  const boostDark = ruleBody(boosted, '.dark .login-auth-canvas');
  results.push(fieldEdge('field edge on its fill', 'light', lightVars));
  results.push(fieldEdge('field edge on its fill', 'dark', darkVars));
  results.push(
    fieldEdge('field edge on its fill (increased contrast)', 'light', (n) => customProperty(boostLight, n) ?? lightVars(n)),
  );
  results.push(
    fieldEdge('field edge on its fill (increased contrast)', 'dark', (n) => customProperty(boostDark, n) ?? darkVars(n)),
  );

  return {
    ok: results.every((r) => r.pass),
    results,
    // What the model actually used. A test asserts these are non-zero, because a zeroed
    // layer is invisible in the ratios alone.
    layers: { sweepPeak, sweepCoreAlpha, tintLight, tintDark },
  };
}
