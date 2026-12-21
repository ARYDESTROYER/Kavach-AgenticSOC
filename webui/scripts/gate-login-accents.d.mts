/**
 * Types for the sign-in identity accent gate (gate-login-accents.mjs).
 * Hand-written so the Vitest CI wiring (design-gates.test.ts) type-checks cleanly.
 */

/** WCAG AA bar for normal-size text (4.5). */
export const TEXT_BAR: number;
/** WCAG 1.4.11 bar for the parts of a control (3). */
export const NON_TEXT_BAR: number;

export interface LoginAccentResult {
  /** Human-readable identity of the composite that was measured. */
  name: string;
  /** 'light' or 'dark': which theme's values were applied. */
  theme?: string;
  /** The bar this composite had to clear. */
  bar?: number | null;
  /** Measured ratio, or null when a value could not be resolved. */
  ratio?: number | null;
  pass: boolean;
  /** Populated only when a value is missing outright. */
  detail?: string;
}

export interface LoginAccentLayers {
  /** Peak opacity the sweep keyframe reaches. */
  sweepPeak: number;
  /** Alpha of the sweep gradient's core stop. */
  sweepCoreAlpha: number;
  /** Declared opacity of the overlay tint, per theme. */
  tintLight: number;
  tintDark: number;
}

export interface LoginAccentCheck {
  ok: boolean;
  results: LoginAccentResult[];
  /** What the compositing model actually used; absent on an early hard failure. */
  layers?: LoginAccentLayers;
}

/** [r, g, b] with each channel in 0..1, the scale `theme-css.mjs` uses. */
export type Rgb = number[];

export interface GradientStop {
  rgb: Rgb;
  /** Declared stop position as a 0..1 fraction, or null when it was omitted. */
  pos: number | null;
  /** The stop's source text (`#rrggbb` or `rgb(...)`). */
  raw: string;
}

export function checkLoginAccents(): LoginAccentCheck;
export function gradientStops(value: string): GradientStop[];
export function sampleGradient(stops: GradientStop[], t: number): Rgb;
export function over(bottom: Rgb, top: Rgb, alpha: number): Rgb;
export function overlayBlend(bottom: Rgb, top: Rgb): Rgb;
