/**
 * Types for the CVD gate (gate-cvd.mjs). See DESIGN_STANDARD §1.4/§12.5.
 * Hand-written so the Vitest CI wiring (design-gates.test.ts) type-checks cleanly.
 */
export interface CvdProblem {
  /** 'light' | 'dark'. */
  theme: string;
  /** 'structure' | 'normal' | 'protan' | 'deutan' | 'tritan'. */
  sim: string;
  /** First `--chart-*` token in the pair (or the unresolved token for 'structure'). */
  a: string;
  /** Second `--chart-*` token in the pair (or '—' for 'structure'). */
  b: string;
  /** Measured CIELAB ΔE (rounded), or null for 'structure'. */
  de: number | null;
  /** The floor of the problem's group (the JND, 2.3, unless the group sets its own). */
  floor: number;
  /** The group the pair belongs to. */
  group?: string;
}

export interface CvdResult {
  ok: boolean;
  problems: CvdProblem[];
  /** Advisory grayscale collapses (not failures — see gate doc comment). */
  advisories: CvdProblem[];
  /** Count of chart tokens that resolved across both themes (16 when all present). */
  resolved: number;
}

export function checkCvd(): CvdResult;

/** The categorical chart ramp tokens. */
export const CHART_TOKENS: string[];
/** The severity, status and verdict axes, one no-collapse group each. */
export const SEMANTIC_AXES: Record<string, string[]>;
/** Round 18: charts that mix semantic and ramp tokens (the disposition donut), one group each. */
export const CATEGORICAL_SETS: Record<string, string[]>;
/** Round 21 (UIG1-D11): sets with their own ΔE floor (the Case Manager queue rail). */
export const RAIL_SETS: Record<string, { tokens: string[]; floor: number }>;
