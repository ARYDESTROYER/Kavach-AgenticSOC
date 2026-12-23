/**
 * Round 21 (KGD SPEC 5.5): the shapes of the two files `scripts/build_key_guides.py` writes
 * from `docs/guides/keys/*.toml`. The index is small and imported by the hosts through
 * `lookup.ts`; the guides file is imported only by the lazy panel. Every string is trusted
 * repository copy, validated as plain text by the generator, and still rendered as text.
 */

export type GuideSurface = 'source' | 'enrichment' | 'secret' | 'notification' | 'sso';

export interface KeyGuideIndexEntry {
  surface: GuideSurface;
  id: string;
  /** `null`: any field (an enrichment provider without a field, a secret, a channel). */
  field: string | null;
  /** The guide id. */
  guide: string;
  /** The guide's title, for labelled triggers and the region's name. */
  title: string;
  /** Help Center path with anchor, such as `sources/keys/#elasticsearch-read-key`. */
  help: string;
}

/** One target row of the index file: `[surface, id, field, guide id]`. */
export type KeyGuideIndexTarget = [GuideSurface, string, string | null, string];

/**
 * `guide-index.gen.json` (schema 2, review KGD2-C1): each guide's title and Help Center path
 * once, then one compact row per target, so the hosts' shared chunk repeats no text.
 * `lookup.ts` reads `guides` and `targets` as named imports, so the bundle leaves out
 * `schema` and `generator`.
 */
export interface KeyGuideIndexFile {
  schema: 2;
  generator: 'scripts/build_key_guides.py';
  guides: Record<string, { title: string; help: string }>;
  targets: KeyGuideIndexTarget[];
}

/**
 * An image under `assets/guides/` of the Help Center bundle. `width` and `height` are CSS
 * pixels: a drawing's viewBox (640 by H), a Console crop's header size divided by its
 * capture scale (608 by 380).
 */
export interface KeyGuideImage {
  src: string;
  width: number;
  height: number;
}

export interface KeyGuideFigure {
  kind: 'schematic' | 'console';
  /** The picture title: "Step n: " and what it shows, for a drawing and a Console crop alike. */
  title: string;
  alt: string;
  light: KeyGuideImage;
  dark: KeyGuideImage;
}

export type KeyGuideCodeLanguage = 'json' | 'bash' | 'yaml' | 'http' | 'text';

export interface KeyGuideCode {
  language: KeyGuideCodeLanguage;
  body: string;
  /** The index pattern placeholder the Console may replace (KGD-D15), else `null`. */
  patterns: string | null;
}

export interface KeyGuideStep {
  text: string;
  code: KeyGuideCode | null;
  figure: KeyGuideFigure | null;
}

export interface KeyGuideLink {
  label: string;
  href: string;
  publisher: string;
}

export interface KeyGuideSee {
  id: string;
  title: string;
  help: string;
}

export interface KeyGuide {
  id: string;
  title: string;
  /** `YYYY-MM-DD`. */
  verified_on: string;
  verified_against: string;
  warnings: string[];
  steps: KeyGuideStep[];
  links: KeyGuideLink[];
  /** Help Center path with anchor. */
  help: string;
  see: KeyGuideSee[];
}

export interface KeyGuidesFile {
  schema: 1;
  generator: 'scripts/build_key_guides.py';
  guides: KeyGuide[];
}

/** Index patterns a guide may write into its code, and whose they are (KGD-D15). */
export interface GuidePatterns {
  values: string[];
  of: 'source' | 'deployment';
}
