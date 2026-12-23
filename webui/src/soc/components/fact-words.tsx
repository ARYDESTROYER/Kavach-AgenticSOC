/**
 * Case facts as glyph and words (Round 21, package UIG1, SPEC section 4.1; ui-standard "Fact
 * grammar").
 *
 * A STATE (an outcome, a pending disposition, an AI verdict, an urgency) is a glyph and words
 * with no border, no fill and no padding. A NUMBER (risk, confidence) is a tabular figure; risk,
 * whose bands the product defines, takes its band word in the band's text colour. A chip is
 * only for a label or a tag. These replace `OutcomeBadge`, `DispositionBadge`, `AiVerdictChip`,
 * `VerdictBadge`, `RiskBadge`, `ConfidenceBadge`, `UrgencyPill` and `AutoClosedBadge` on the case
 * surfaces (the chips stay exported from `badges.tsx` for one release).
 *
 * The case axes stay distinct without chips (UIG1-D3): the outcome of record always draws the
 * ACTOR glyph (a person, the AI, or "not recorded"), never a severity glyph, so a closed High
 * case classified Suspicious reads the orange triangle of "High severity" beside the orange
 * person of "Suspicious". The pending disposition keeps its own value glyph, so a value glyph
 * still means nobody has classified the case yet.
 *
 * Every component is a `forwardRef` span that spreads the rest of its props on its root, as the
 * `Badge` it replaces did, so a Radix `asChild` trigger can take any of them directly. Every
 * string rendered is controlled copy or a plain text node (#9). Lazy only: page chunks import
 * this module, never a first-paint module. Presentation only (#3).
 */
import * as React from 'react';
import { Bot, HelpCircle, UserCheck, type LucideIcon } from 'lucide-react';

import { cn } from '@/lib/cn';
import { DASH, displayBand, displayScore, humanizeToken } from '@/lib/format';
import { caseUrgency, verdictIconKey } from './badges';
import { canonicalVerdict, confidencePercent, dispositionWords, outcomeCellText, verdictWords, type CaseOutcome } from './outcome';
import { SEMANTIC_ICON, VERDICT_COLOR } from './palette';
import { ProvenanceTag } from './ProvenanceTag';
import { SEVERITY_LABEL } from './semantic-labels';

/** The text colour of a palette token name (the one authority, palette.ts). */
const TOKEN_TEXT: Readonly<Record<string, string>> = {
  critical: 'text-critical-text',
  high: 'text-high-text',
  medium: 'text-medium-text',
  low: 'text-low-text',
  info: 'text-info-text',
  warning: 'text-warning-text',
  success: 'text-success-text',
  muted: 'text-muted-foreground',
  primary: 'text-primary',
};
/** Words and glyph sizes, as CaseStatus: sm for a cell or row, md for a record header. */
const WORDS = { sm: 'text-xs', md: 'text-sm' } as const;
const GLYPH = { sm: 'size-3', md: 'size-3.5' } as const;
type FactSize = keyof typeof WORDS;

const MUTED = 'text-muted-foreground';

/** The text colour class of a disposition value, by the verdict axis (palette.ts). */
function dispositionTone(disposition: string | null | undefined): string {
  const key = disposition ? verdictIconKey(disposition) : '';
  const token = key ? (VERDICT_COLOR as Readonly<Record<string, string>>)[key] : undefined;
  return TOKEN_TEXT[token ?? 'muted'] ?? MUTED;
}

/* ------------------------------------------------------------------------------------- */
/* Outcome of record                                                                       */

/** The actor glyph of an outcome (UIG1-D3), or undefined while it is pending. */
function outcomeIcon(outcome: CaseOutcome): LucideIcon | undefined {
  switch (outcome.source) {
    case 'analyst':
    case 'analyst_policy':
    case 'review':
      return UserCheck;
    case 'agent_auto':
      return Bot;
    case 'analyst_unrecorded':
      return HelpCircle;
    default:
      return undefined;
  }
}

/**
 * The text colour class of an outcome: a person's classification in its disposition's axis
 * colour, an automatic close and a declared benign in the info tone, a review that disagreed
 * in the warning tone, everything without a value muted. Shared with the case header's phone
 * word.
 */
export function outcomeTone(outcome: CaseOutcome): string {
  switch (outcome.source) {
    case 'analyst':
      return outcome.disposition ? dispositionTone(outcome.disposition) : MUTED;
    case 'analyst_policy':
    case 'agent_auto':
      return TOKEN_TEXT.info;
    case 'review':
      return outcome.agreement === 'overrides' ? TOKEN_TEXT.warning : TOKEN_TEXT.info;
    default:
      return MUTED;
  }
}

/** The actor glyph of an outcome (UIG1-D3); null while pending. Shared with the header's phone word. */
export function OutcomeGlyph({ outcome, className }: { outcome: CaseOutcome; className?: string }) {
  const Icon = outcomeIcon(outcome);
  if (!Icon) return null;
  return <Icon className={cn('shrink-0', className)} aria-hidden data-outcome-glyph={outcome.source} />;
}

/** The whole words of an outcome, as the header and the hover card read it. */
function outcomeFullWords(outcome: CaseOutcome): string {
  switch (outcome.source) {
    case 'analyst':
      return dispositionWords(outcome.disposition);
    case 'analyst_policy':
      return 'Declared benign';
    case 'analyst_unrecorded':
      return 'Outcome not recorded';
    case 'review':
      return outcome.headline;
    case 'agent_auto':
      return outcome.aiVerdict === 'FALSE_POSITIVE'
        ? 'Auto-closed as false positive'
        : outcome.aiVerdict === 'TRUE_POSITIVE'
          ? 'Auto-closed as true positive'
          : 'Auto-closed';
    default:
      return '';
  }
}

export interface OutcomeWordProps extends React.HTMLAttributes<HTMLSpanElement> {
  outcome: CaseOutcome;
  /** The cell or row form: the short label, the whole outcome in title and screen reader text. */
  compact?: boolean;
  /** Render the Analyst provenance tag after a person's outcome (full form only). */
  showProvenance?: boolean;
  size?: FactSize;
}

/**
 * The outcome of record as the actor glyph and words. Renders nothing while the outcome is
 * pending: an open case has no outcome yet, and its AI verdict has its own words.
 */
export const OutcomeWord = React.forwardRef<HTMLSpanElement, OutcomeWordProps>(function OutcomeWord(
  { outcome, compact = false, showProvenance = true, size = 'sm', className, ...rest },
  ref,
) {
  if (outcome.source === 'pending') return null;
  const human = outcome.source === 'analyst' || outcome.source === 'analyst_policy';
  const root = cn('inline-flex min-w-0 max-w-full items-center gap-1 font-medium', WORDS[size], outcomeTone(outcome));
  const glyph = <OutcomeGlyph outcome={outcome} className={GLYPH[size]} />;
  if (compact) {
    const text = outcomeCellText(outcome);
    if (!text) return null;
    return (
      <span
        ref={ref}
        data-testid="case-outcome"
        data-outcome-source={outcome.source}
        data-provenance={human ? 'analyst' : undefined}
        title={text.full}
        {...rest}
        className={cn(root, className)}
      >
        {glyph}
        <span className="block min-w-0 truncate">{text.label}</span>
        <span className="sr-only">{`, ${text.full.toLowerCase()}`}</span>
      </span>
    );
  }
  const words = outcomeFullWords(outcome);
  const tagged = showProvenance && human;
  const word = (
    <span
      ref={tagged ? undefined : ref}
      data-testid="case-outcome"
      data-outcome-source={outcome.source}
      {...(tagged ? {} : rest)}
      className={cn(root, !tagged && className)}
    >
      {glyph}
      <span className="block min-w-0 truncate" title={words}>
        {words}
      </span>
    </span>
  );
  if (!tagged) return word;
  return (
    <span ref={ref} {...rest} className={cn('inline-flex min-w-0 items-center gap-1', className)}>
      {word}
      <ProvenanceTag kind="analyst" />
    </span>
  );
});

/* ------------------------------------------------------------------------------------- */
/* Pending disposition                                                                     */

export interface DispositionWordProps extends React.HTMLAttributes<HTMLSpanElement> {
  disposition: string | null | undefined;
  size?: FactSize;
}

/**
 * A disposition nobody has classified yet (the Cases Outcome column only): the value's own
 * glyph and words in its axis colour (UIG1-D4), with no chip. Empty or `none` reads
 * "Undetermined", muted.
 */
export const DispositionWord = React.forwardRef<HTMLSpanElement, DispositionWordProps>(function DispositionWord(
  { disposition, size = 'sm', className, ...rest },
  ref,
) {
  const raw = typeof disposition === 'string' ? disposition.trim() : '';
  const none = !raw || raw.toLowerCase() === 'none';
  const key = none ? '' : verdictIconKey(raw);
  const Icon: LucideIcon = (key && SEMANTIC_ICON[key]) || HelpCircle;
  const words = none ? 'Undetermined' : humanizeToken(raw);
  return (
    <span
      ref={ref}
      data-disposition={key}
      {...rest}
      className={cn(
        'inline-flex min-w-0 max-w-full items-center gap-1 font-medium',
        WORDS[size],
        none ? MUTED : dispositionTone(raw),
        className,
      )}
    >
      <Icon className={cn('shrink-0', GLYPH[size])} aria-hidden />
      <span className="block min-w-0 truncate">{words}</span>
    </span>
  );
});

/* ------------------------------------------------------------------------------------- */
/* AI verdict                                                                              */

export interface AiVerdictWordProps extends React.HTMLAttributes<HTMLSpanElement> {
  verdict: string | null | undefined;
  confidence?: number | null;
  /** The "AI verdict" label before the words (default true). */
  labelled?: boolean;
  /** Extra classes for the label (a narrow header can hide it visually; it stays read). */
  labelClassName?: string;
  /** Extra classes for the verdict words (a narrow header lets only they truncate). */
  wordsClassName?: string;
  /** The verdict an AI run under way will replace: glyph and words muted. */
  previous?: boolean;
  size?: FactSize;
}

const VERDICT_TITLE = 'The AI verdict is a recommendation; a person or the deterministic policy decides.';

/**
 * The AI verdict as the AI glyph and words: visibly a machine recommendation (the Bot glyph and
 * the "AI verdict" label), never drawn like a person's outcome. No verdict reads "Not yet
 * assessed", muted.
 */
export const AiVerdictWord = React.forwardRef<HTMLSpanElement, AiVerdictWordProps>(function AiVerdictWord(
  { verdict, confidence, labelled = true, labelClassName, wordsClassName, previous = false, size = 'sm', className, ...rest },
  ref,
) {
  const words = verdictWords(verdict);
  const pct = confidencePercent(confidence);
  const hasVerdict = Boolean(canonicalVerdict(verdict));
  const quiet = previous || !hasVerdict;
  return (
    <span
      ref={ref}
      data-testid="case-ai-verdict"
      data-verdict-state={previous ? 'previous' : 'current'}
      title={hasVerdict ? VERDICT_TITLE : undefined}
      {...rest}
      className={cn('inline-flex min-w-0 items-center gap-1 font-normal', WORDS[size], className)}
    >
      <Bot className={cn('shrink-0', GLYPH[size], quiet ? MUTED : 'text-primary')} aria-hidden />
      {labelled ? (
        <>
          <span className={cn(MUTED, labelClassName)} aria-hidden={labelClassName ? true : undefined}>
            AI verdict
          </span>
          {labelClassName ? <span className="sr-only">AI verdict</span> : null}
        </>
      ) : null}
      <span className={cn('font-medium', quiet ? MUTED : 'text-foreground', wordsClassName)}>{words}</span>
      {hasVerdict && pct !== null ? <span className="tabular-nums text-muted-foreground">{pct}%</span> : null}
    </span>
  );
});

/* ------------------------------------------------------------------------------------- */
/* Risk and confidence figures                                                             */

export interface RiskFigureProps extends React.HTMLAttributes<HTMLSpanElement> {
  score: number | null | undefined;
  /** The label before the number; null leaves it out (a column already headed Risk). */
  label?: string | null;
  /** The band word after the number (default true). */
  bandWord?: boolean;
  /** Extra classes for the band word (the header may hide it in a narrow pane, UIG1-D13). */
  bandClassName?: string;
  size?: FactSize;
}

/**
 * A risk score as a figure: "Risk 21 Low", the label muted, the number in foreground tabular
 * figures and the band word in the band's text colour. The number and the band come from the
 * one rounding rule (`displayScore`, `displayBand`), so the figure always agrees with the risk
 * explainer. The visible text is the accessible text; a missing score reads "Risk not scored".
 */
export const RiskFigure = React.forwardRef<HTMLSpanElement, RiskFigureProps>(function RiskFigure(
  { score, label = 'Risk', bandWord = true, bandClassName, size = 'sm', className, ...rest },
  ref,
) {
  const n = displayScore(score);
  if (n === null) {
    return (
      <span
        ref={ref}
        data-risk-band=""
        {...rest}
        className={cn('whitespace-nowrap', WORDS[size], MUTED, className)}
      >
        {label ? `${label} ` : ''}
        <span aria-hidden>{DASH}</span>
        <span className="sr-only">not scored</span>
      </span>
    );
  }
  const band = displayBand(n);
  return (
    <span
      ref={ref}
      data-risk-band={band}
      {...rest}
      className={cn('inline-flex items-baseline gap-1 whitespace-nowrap tabular-nums', WORDS[size], className)}
    >
      {label ? (
        <>
          <span className={MUTED}>{label}</span>{' '}
        </>
      ) : null}
      <span className="font-medium text-foreground">{n}</span>
      {bandWord ? (
        <>
          {' '}
          <span className={cn('font-medium', TOKEN_TEXT[band], bandClassName)}>{SEVERITY_LABEL[band]}</span>
        </>
      ) : null}
    </span>
  );
});

export interface ConfidenceFigureProps extends React.HTMLAttributes<HTMLSpanElement> {
  confidence: number | null | undefined;
  /** Words after the figure, muted (" confidence" on Approvals and the hover card). */
  suffix?: string;
}

/**
 * The AI confidence as a plain figure, "55%", in foreground tabular figures with no colour: the
 * product defines no confidence bands (UIG1-D6). A missing value reads a muted dash, and
 * "Confidence not recorded" to assistive technology.
 */
export const ConfidenceFigure = React.forwardRef<HTMLSpanElement, ConfidenceFigureProps>(function ConfidenceFigure(
  { confidence, suffix, className, ...rest },
  ref,
) {
  const pct = confidencePercent(confidence);
  if (pct === null) {
    return (
      <span ref={ref} data-confidence="" {...rest} className={cn('whitespace-nowrap', className)}>
        <span aria-hidden className={MUTED}>
          {DASH}
        </span>
        <span className="sr-only">Confidence not recorded</span>
      </span>
    );
  }
  return (
    <span ref={ref} data-confidence={pct} {...rest} className={cn('whitespace-nowrap', className)}>
      <span className="tabular-nums text-foreground">{pct}%</span>
      {suffix ? <span className={MUTED}>{suffix}</span> : null}
    </span>
  );
});

/* ------------------------------------------------------------------------------------- */
/* Urgency                                                                                 */

export interface UrgencyWordProps extends React.HTMLAttributes<HTMLSpanElement> {
  createdAt?: string | null;
  riskScore?: number | null;
  status?: string | null;
  /** The advisory band from the server (`Case.urgency_band`), shown when the case is open. */
  band?: string | null;
  size?: FactSize;
}

/**
 * How urgent an open case is, read like severity (UIG1-D7): the band glyph and the word
 * ("Urgent", "High", "Medium", "Low") in the band's text colour. A closed case draws the dash
 * and reads "Not urgent".
 * The same derivation as `UrgencyPill` (`caseUrgency`).
 */
export const UrgencyWord = React.forwardRef<HTMLSpanElement, UrgencyWordProps>(function UrgencyWord(
  { createdAt, riskScore, status, band, size = 'sm', className, ...rest },
  ref,
) {
  const u = caseUrgency({ createdAt, riskScore, status, band });
  if (!u) {
    return (
      <span ref={ref} data-urgency="" {...rest} className={cn('inline-flex items-center', WORDS[size], MUTED, className)}>
        <span aria-hidden>{DASH}</span>
        <span className="sr-only">Not urgent</span>
      </span>
    );
  }
  const Icon = SEMANTIC_ICON[u.band];
  return (
    <span
      ref={ref}
      data-urgency={u.band}
      {...rest}
      className={cn('inline-flex min-w-0 items-center gap-1 font-medium', WORDS[size], TOKEN_TEXT[u.band], className)}
    >
      {Icon ? <Icon className={cn('shrink-0', GLYPH[size])} aria-hidden /> : null}
      <span className="block min-w-0 truncate" title={u.label}>
        {u.label}
      </span>
    </span>
  );
});
