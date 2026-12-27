/**
 * Types for the WCAG contrast gate (gate-contrast.mjs). See DESIGN_STANDARD §6.3.
 * Hand-written so the Vitest CI wiring (design-gates.test.ts) type-checks cleanly.
 */
export interface ContrastResult {
  /** 'light' | 'dark'. */
  theme: string;
  /** Human-readable axis name (e.g. 'critical-text (text)'). */
  name: string;
  /** 'text' | 'text-wash' | 'on-fill' | 'nontext' | 'panel-text' | 'panel-text-wash' | 'panel-nontext' | 'separation' | 'sign-in-text' | 'sign-in-nontext' | 'selected-text' | 'menu-highlight' | 'severity-word'. */
  kind: string;
  /** The bar this axis must clear (4.5 or 3.0; a grouped-panel separation's own floor). */
  bar: number;
  /** Measured ratio (rounded), or null when a token failed to resolve. */
  ratio: number | null;
  /** True when ratio ≥ bar. */
  pass: boolean;
}

export interface ContrastCheckResult {
  ok: boolean;
  results: ContrastResult[];
}

export function checkContrast(): ContrastCheckResult;

/** Semantic axes measured as small text over a 10% same-axis wash. */
export const TEXT_WASH_AXES: string[];
/** Semantic base fills measured as a graphic on the card. */
export const SEMANTIC_FILL_AXES: string[];
/** Text tokens measured on a grouped panel (`--panel`) and on its hovered row. */
export const PANEL_TEXT_AXES: string[];
/** Text tokens measured on the panel's muted step (`--panel-muted`). */
export const PANEL_MUTED_TEXT_AXES: string[];
/** The floor for the panel against the canvas. */
export const PANEL_SEPARATION: number;
/** Round 17: the provenance icon tokens measured on the panel and its hovered row (3:1). */
export const PANEL_ICON_AXES: string[];
/** Round 19: the severity bands whose `--panel-<band>-text` word is measured on the hovered row and the selected wash. */
export const SEVERITY_WORD_AXES: string[];
export const SUMMARY_FILL_AXES: string[];
/** Round 17 review: the text tokens the case's side sheets draw flat on `--card` (4.5:1). */
export const SHEET_TEXT_AXES: string[];
/** The floor for the panel's muted step against the panel. */
export const PANEL_MUTED_SEPARATION: number;
/** The floor for the in-panel hover (and the selected wash) against the panel. */
export const PANEL_HOVER_SEPARATION: number;
/** The floor for one notch between neighbouring in-panel states (muted, hover, selected). */
export const PANEL_STEP_SEPARATION: number;
/** The alpha of the KPI tiles' hover wash (`hover:bg-accent/30`). */
export const KPI_HOVER_WASH_ALPHA: number;
/** The rule that holds the sign-in page's identity canvas tokens. */
export const SIGN_IN_SCOPE: string;
/** Text tokens measured on the sign-in page's slab and canvas. */
export const SIGN_IN_TEXT_AXES: string[];
/** The surfaces the sign-in text is measured on. */
export const SIGN_IN_SURFACES: Array<{ name: string; token: string }>;
/** The sign-in page's field edges and focus ring, with the surface each is measured on. */
export const SIGN_IN_NON_TEXT_AXES: Array<{ name: string; fg: string; bg: string }>;
/** The ink a selected tab or pressed tile raises its muted text to. */
export const SELECTED_TEXT_AXES: string[];
/** The selected fills that ink is measured on (`--accent`, `--panel-accent`). */
export const SELECTED_FILLS: string[];
/** Round 18: the highlighted menu row's leading rule, against the row's wash and the popover (3:1). */
export const MENU_HIGHLIGHT_AXES: Array<{ name: string; fg: string; bg: string }>;
/** Round 21 (UIG1): the fact word axes, measured on every ground they sit on (4.5:1). */
export const FACT_WORD_AXES: string[];
/** Round 21 (UIG1-D9): the queue rail fills, measured on the panel and the queue row grounds (3:1). */
export const QUEUE_RAIL_AXES: string[];
/** Round 21 (UIG1): the queue's row grounds, a token composited over the panel at an alpha per theme. */
export const QUEUE_ROW_GROUNDS: Record<string, { token: string; light: number; dark: number }>;
