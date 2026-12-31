/**
 * The sentences the Console says about how a runbook is chosen (Round 21, R21-RBS SPEC
 * section 9, with SIGNOFF W2 for the Demo copy and D-19 for the methods this release holds
 * back): the Settings cards, the confirm, the Compare sheet, Why this runbook, Start runbook,
 * the editor, the trial view and Performance read them here.
 *
 * Two small homes sit beside it so this module is reached only from lazy chunks and the entry
 * chunk's preload map never names it (zero entry bytes): `case-line.ts` holds the strip line,
 * the Summary chip and the inputs row the case pages draw, and `config.ts` the Settings group
 * caption and the editor's view of `runbooks.selection`. Neither imports this module, and this
 * module imports neither; `__tests__/method-words.test.ts` pins the shared labels together.
 *
 * Plain functions over plain values: nothing renders or fetches.
 * Rule names, titles and the AI's reason are untrusted data: callers render the strings these
 * functions return as text nodes (#9). No sentence says choosing a runbook leaves the verdict
 * alone (RBS-D24): a runbook that guides the agent can change what it concludes, and code, not
 * a runbook, closes or escalates a case (#3).
 */
import type {
  RunbookSelectionAi,
  RunbookSelectionFactor,
  RunbookSelectionMethod,
  RunbookSelectionPosture,
  RunbookSelectionRecord,
} from '@/lib/types-runbooks';

// --------------------------------------------------------------------------- //
// Methods
// --------------------------------------------------------------------------- //
/** The four methods, in the order every list shows them. */
export const SELECTION_METHODS: readonly RunbookSelectionMethod[] = ['rules', 'scored', 'similar', 'ai_shortlist'];

/** The method's name (RBS-D1). */
export const METHOD_LABEL: Readonly<Record<RunbookSelectionMethod, string>> = Object.freeze({
  rules: 'Rules',
  scored: 'Weighted score',
  similar: 'Similar description',
  ai_shortlist: 'AI picks from a shortlist',
});

/** The short chip label (the Summary module, 9.8). */
export const METHOD_CHIP: Readonly<Record<RunbookSelectionMethod, string>> = Object.freeze({
  rules: 'Rules',
  scored: 'Weighted score',
  similar: 'Similar description',
  ai_shortlist: 'AI picks',
});

/** A value the server sent, read as a method; anything else is Rules. */
export function asMethod(value: unknown): RunbookSelectionMethod {
  return value === 'scored' || value === 'similar' || value === 'ai_shortlist' ? value : 'rules';
}

/** The method's name, or Rules for anything else. */
export function methodLabel(value: unknown): string {
  return METHOD_LABEL[asMethod(value)];
}

// --------------------------------------------------------------------------- //
// 9.1 Settings
// --------------------------------------------------------------------------- //
export const CONTROL_LABEL = 'How a runbook is chosen';

export const CONTROL_HELP =
  'Applies to new investigations and new attachments. Runs already on a case keep the reason they were attached.';

/**
 * After CONTROL_HELP while a method other than the current one can be chosen (SIGNOFF I4):
 * only then can a save end trials.
 */
export const CONTROL_HELP_TRIALS = 'Saving a different method ends running runbook trials.';

/**
 * In place of CONTROL_HELP_TRIALS and the Demo notice while the server names Rules as the only
 * method that can be chosen (SIGNOFF I4): no choice, no save that ends a trial, nothing to hold
 * in the Demo. This release offers Weighted score and AI picks beside Rules (SIGNOFF I104), so
 * the line shows only beside a server that holds every other method back.
 */
export const ONLY_METHOD_LINE = 'Rules is the only method that can be chosen, and Compare methods shows what the others would choose.';

/** RBS-D24, word for word: Settings, the Why popover footer and the Help Center. */
export const GUIDANCE_SENTENCE =
  'A runbook that guides the agent can change what it concludes. A runbook never closes or escalates a case: code decides that against your auto-close policy.';

export const SHARED_LINE =
  'Every method chooses among Published runbooks only. A choice that is not confident is attached for people only and never guides the agent.';

export const DEFAULT_BADGE = 'Default';

/** One card's description; AI picks names the shortlist size. */
export function cardDescription(method: RunbookSelectionMethod, shortlistSize = 3): string {
  switch (method) {
    case 'rules':
      return 'The runbook whose Applies when conditions match: a rule first, then a technique, then other conditions.';
    case 'scored':
      return "Scores each runbook on the case's rule, ATT&CK techniques, entity type, source and severity. Runbooks whose Applies when conditions match come first. Its other conditions (entity type, source, severity, verdict, status, tags, event count) still have to hold.";
    case 'similar':
      return "Compares the detection's name and techniques with the title, summary, Use when and search phrases of each runbook a rule or a technique points to. Runbooks whose Applies when conditions match come first.";
    case 'ai_shortlist':
      return `Code shortlists up to ${shortlistSize.toLocaleString()} runbooks; on close calls the AI picks one or none. Runbooks whose Applies when conditions match come first. When the AI cannot answer, the weighted score decides.`;
  }
}

/** One card's chips (plain text). */
export const CARD_CHIPS: Readonly<Record<RunbookSelectionMethod, readonly string[]>> = Object.freeze({
  rules: ['No model call', 'Same answer every time'],
  scored: ['No model call', 'Same answer every time', 'Shows each factor'],
  similar: ['No model call', 'Same answer every time', 'Shows the words both share'],
  ai_shortlist: ['A model call on close calls', 'In the daily AI budget'],
});

/**
 * Why a method cannot be chosen in this release, one reason per method (SIGNOFF S5, W6 and
 * I104). Similar description is held back: on the second holdout, test cases written apart from
 * the code, it chose an acceptable runbook more often than Rules but by less than the margin
 * gate G10 fixed before testing. Weighted score and AI picks pass every gate there and can be
 * chosen; their reasons say what holds a method back, for a server that lists either as
 * unavailable. Rules is always available and has none.
 */
export const UNAVAILABLE_LABEL = 'Not available in this release';
export const UNAVAILABLE_REASON: Readonly<Record<Exclude<RunbookSelectionMethod, 'rules'>, string>> = Object.freeze({
  scored:
    'In testing before release it did not pass every quality check, so it is held back. Compare methods still shows what it would choose.',
  similar:
    'In testing before release it chose better than Rules, but not by the margin set before testing, so it is held back. Compare methods still shows what it would choose.',
  ai_shortlist:
    'In testing before release it did not pass every quality check, so it is held back. Compare methods still shows what it would choose.',
});

/** Why `method` cannot be chosen in this release; null for Rules, which always can. */
export function unavailableReason(method: RunbookSelectionMethod): string | null {
  return method === 'rules' ? null : UNAVAILABLE_REASON[method];
}

/**
 * The methods a person may choose in this release, for the editor's preview note. The same list
 * as `config.ts`'s `SELECTION_METHODS_AVAILABLE_FALLBACK` (pinned together in the test): the
 * editor chunk reads it here so `config.ts` stays in the Settings chunk alone and the entry's
 * preload map is unchanged.
 */
export const METHODS_OFFERED: readonly RunbookSelectionMethod[] = ['rules', 'scored', 'ai_shortlist'];

/** Under the editor's Preview with when the method cannot be chosen in this release (D-31). */
export const PREVIEW_UNAVAILABLE_NOTE = `${UNAVAILABLE_LABEL}. This shows what it would choose.`;

export const FIELD_MIN_SCORE = {
  label: 'Least score to guide the agent',
  help: 'A runbook below it can still be attached for people when it scores at least half of this. Default 0.40.',
};
export const FIELD_SIMILAR_MIN = {
  label: 'Least similarity',
  help: "How closely the detection's words must match a runbook's own text. Higher is stricter. Default 2.5.",
};
export const FIELD_SIMILAR_MARGIN = {
  label: 'Lead over the next runbook',
  help: 'How far ahead of the next runbook the best one must be to guide the agent. Default 40%.',
};
export const FIELD_AI_CLOSE_CALLS = {
  label: 'Ask the AI only on close calls',
  help: 'When code is confident it decides, and no model is called. Off: the AI is asked whenever two or more runbooks are on the shortlist.',
};
export const FIELD_AI_SHORTLIST = {
  label: 'Runbooks on the shortlist',
  help: 'How many runbooks the AI chooses among. Default 3.',
};
export const FIELD_SOURCE_TECHNIQUES = {
  label: 'Use techniques the source reports',
  help: "Read ATT&CK technique ids from the detection's own fields, such as threat.technique.id or rule.mitre.id. They count for less than techniques you declare in Detection & Rules.",
};

export const COMPARE_ROW = {
  label: 'Compare methods',
  help: 'What each method would choose on your last 500 cases of 30 days. Changes nothing.',
  button: 'Compare',
  disabledHint: 'Comparing needs permission to read runbooks and cases.',
};

/**
 * The Demo notice (SIGNOFF W2, which replaces the SPEC 9.1 refusal): a method chosen while
 * Demo Mode is on is held in the Demo session and never stored. Shown only while a method
 * other than the current one can be chosen (SIGNOFF I4).
 */
export const DEMO_NOTICE =
  'The method you choose here lasts for this Demo session and changes nothing stored. New Demo cases follow it; the seeded Demo history keeps the runbooks Rules chose.';

// --------------------------------------------------------------------------- //
// 9.2 Confirm dialog
// --------------------------------------------------------------------------- //
export const CONFIRM_TITLE = 'Change how runbooks are chosen?';

/** "From Rules to Weighted score." (the confirm's first sentence, readable list or not). */
export function confirmFromTo(from: RunbookSelectionMethod, to: RunbookSelectionMethod): string {
  return `From ${METHOD_LABEL[from]} to ${METHOD_LABEL[to]}.`;
}

export function confirmLead(from: RunbookSelectionMethod, to: RunbookSelectionMethod): string {
  return `${confirmFromTo(from, to)} Running runbook trials end when you save, because a trial compares runbooks chosen one way. Each keeps its reading so far, and the person who started it is told:`;
}

export function confirmTrialLine(title: string, version: number): string {
  return `${title}, version ${version.toLocaleString()}`;
}

/** The trials the viewer cannot open, after the listed ones or on their own. */
export function confirmHiddenLine(hidden: number, listed: number): string {
  if (listed > 0) return `and ${hidden.toLocaleString()} more you cannot open`;
  return hidden === 1 ? '1 trial you cannot open' : `${hidden.toLocaleString()} trials you cannot open`;
}

export const CONFIRM_COMPARISON_CONTINUES = 'The investigator log access comparison continues.';
export const CONFIRM_UNREADABLE = 'Running runbook trials, if there are any, end when you save.';
export const CONFIRM_ACTION = 'Change method';
/** Shown under the cards while the trials a change would end are read (after 200 ms, L rules). */
export const CONFIRM_CHECKING = 'Checking running runbook trials';

export function confirmCancel(from: RunbookSelectionMethod): string {
  return `Keep ${METHOD_LABEL[from]}`;
}

// --------------------------------------------------------------------------- //
// 9.3 Why this runbook
// --------------------------------------------------------------------------- //
export const WHY_TITLE = 'Why this runbook';
export const DETAILS_BUTTON = 'Details';
export const START_ANOTHER = 'Wrong runbook? Start another runbook.';

/** "Chosen by Weighted score." */
export function methodLine(method: RunbookSelectionMethod): string {
  return method === 'ai_shortlist' ? 'Chosen by the AI from a shortlist.' : `Chosen by ${METHOD_LABEL[method]}.`;
}

/** AI picks from a shortlist decided by code: the method that decided, and why the AI was not asked. */
export function decidedByCodeLine(decidedBy: RunbookSelectionMethod): string {
  return `Chosen by ${METHOD_LABEL[decidedBy]}. AI picks from a shortlist did not need the AI here: code was confident.`;
}

/** The posture, worded as an attachment (RBS-D23); null for a fallback or no pick. */
export function postureLine(posture: RunbookSelectionPosture): string | null {
  if (posture === 'guides_agent') return 'Attached automatically: a confident choice.';
  if (posture === 'people_only') {
    return 'Attached for people only: the choice was not confident, so it is a checklist for people and never guidance for the agent.';
  }
  return null;
}

/**
 * Whether the runbook guided the investigation (RBS-D23). `title` is the current title of
 * `guided_by` when the viewer has it, else its id.
 */
export function guidanceLine(guided: boolean | null | undefined, guidedBy: string | null | undefined, title?: string | null): string {
  if (guided === true) return 'The investigation was guided by this runbook.';
  if (guided === false && guidedBy) return `The investigation was guided by ${title || guidedBy}, not this runbook.`;
  if (guided === false) return 'The investigation was not given a runbook.';
  return 'This case does not record which runbook guided its investigation.';
}

export const EXACT_MATCH_LINE =
  'Its Applies when conditions match this case, so every method chooses among the runbooks that match.';

/**
 * A score with at most `maxDigits` decimals and at least `minDigits`: 0.505 is "0.505", a bar
 * of 0.4 is "0.40", 2.5 with two digits is "2.50".
 */
export function scoreText(value: number | null | undefined, maxDigits = 4, minDigits = 2): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 'not recorded';
  const text = value.toFixed(maxDigits);
  if (maxDigits <= minDigits) return text;
  return text.replace(new RegExp(`(\\.\\d{${minDigits}}\\d*?)0+$`), '$1');
}

/**
 * A score in a plain line (review RBS-X15): two decimals, half up, as the bars and their
 * captions show it; the four it is computed to when two would misstate how it compares with
 * `bar` (0.3995 is under a bar of 0.40, never "0.40 against a bar of 0.40"). The Explain panel
 * always shows the four.
 */
export function plainScore(value: number | null | undefined, bar?: number | null): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 'not recorded';
  const two = Math.floor((Math.round(value * 10_000) + 50) / 100) / 100;
  if (typeof bar === 'number' && Number.isFinite(bar) && value >= bar !== two >= bar) return scoreText(value);
  return two.toFixed(2);
}

export function scoredSummary(score: number | null | undefined, bar: number | null | undefined): string {
  return `Score ${plainScore(score, bar)} against a bar of ${plainScore(bar)}.`;
}

/** No runner-up reads as such, never as a runbook that scored 0. */
export function similarSummary(score: number | null | undefined, runnerUp: number | null | undefined): string {
  if (typeof runnerUp !== 'number') return `${scoreText(score, 2)}; no other runbook came close.`;
  return `${scoreText(score, 2)} against ${scoreText(runnerUp, 2)} for the next runbook.`;
}

const CONFIDENCE_WORD = { high: 'high', medium: 'medium', low: 'low' } as const;

/** The AI's choice: "AI choice: Brute force, medium confidence." */
export function aiChoiceLine(title: string, confidence: RunbookSelectionAi['confidence']): string {
  const word = confidence ? CONFIDENCE_WORD[confidence] : 'unstated';
  return `AI choice: ${title}, ${word} confidence.`;
}

export const AI_NONE_LINE = 'The AI chose none of them, so the fallback was attached.';
export const AI_REASON_LABEL = 'Reason (AI text):';
export const AI_REUSED_LINE = 'The AI chose this before the investigation.';
export const AI_SHORTLIST_HEADING = 'Shortlist';

/** The words of an AI failure (9.3). */
export const AI_FAILURE_WORDS: Readonly<Record<string, string>> = Object.freeze({
  budget: 'the AI budget for today is used up',
  timeout: 'it took too long',
  provider: 'the AI service did not answer',
  invalid: 'its answer was not on the shortlist',
  parse: 'its answer could not be read',
});

/** "The AI could not answer (it took too long), so Weighted score chose." */
export function aiFailureLine(reason: string, decidedBy: RunbookSelectionMethod): string {
  const words = AI_FAILURE_WORDS[reason] ?? 'it could not be asked';
  return `The AI could not answer (${words}), so ${METHOD_LABEL[decidedBy]} chose.`;
}

/** One factor's label (9.3); words for entity types, sources and severities come from the caller. */
export function factorLabel(
  factor: Pick<RunbookSelectionFactor, 'name' | 'value' | 'origin'>,
  words: { entity?: (v: string) => string; severity?: (v: string) => string; source?: (v: string) => string } = {},
): string {
  const value = String(factor.value ?? '');
  switch (factor.name) {
    case 'rule':
      return `Rule ${value}`;
    case 'applies_when':
      return 'Applies when matched';
    case 'technique':
      if (factor.origin === 'source') return `Technique ${value}, reported by the source`;
      if (factor.origin === 'model') return `Technique ${value}, from the investigation`;
      return `Technique ${value}, declared in Detection & Rules`;
    case 'technique_family':
      return `Same technique family as ${value}`;
    case 'tactic':
      return `Shared tactic ${value}`;
    case 'entity_type':
      return `Entity type ${words.entity ? words.entity(value) : value}`;
    case 'source':
      return `Source ${words.source ? words.source(value) : value}`;
    case 'severity':
      return `Severity ${words.severity ? words.severity(value) : value} or higher`;
    case 'priority':
      return `Priority ${value}`;
  }
}

export const SHARED_WORDS_HEADING = 'Words both share';

/** "From the detection name X and the techniques T1110, T1078." (parts left out when empty). */
export function similarSourceLine(names: readonly string[], techniques: readonly string[]): string | null {
  const parts: string[] = [];
  if (names.length) parts.push(`the detection name ${names.join(', ')}`);
  if (techniques.length) parts.push(`the techniques ${techniques.join(', ')}`);
  return parts.length ? `From ${parts.join(' and ')}.` : null;
}

export function howItWorksHeading(method: RunbookSelectionMethod): string {
  return `How ${METHOD_LABEL[method]} works`;
}

/** "How {method} works": Rules keeps today's three paragraphs (the popover's own text). */
export const HOW_IT_WORKS: Readonly<Record<Exclude<RunbookSelectionMethod, 'rules'>, string>> = Object.freeze({
  scored:
    "When runbooks' Applies when conditions match the case, it chooses among those. Otherwise each runbook whose other conditions hold gets points for a matching rule, a matching technique (more for the same technique than for its parent, less when the source or the investigation reported it), its entity type, source and severity, and a little for its priority. The best runbook that a rule or a technique backs and that clears the bar guides the agent; one below the bar is attached for people only.",
  similar:
    "When a runbook's Applies when conditions match, it is chosen among those, and when their words are too alike to tell them apart, the weighted score decides. Otherwise the detection's name, rule and techniques are compared with the title, summary, Use when and search phrases of each runbook that a rule, a technique or a shared tactic points to, so words alone never choose a runbook. It guides the agent when the best runbook leads clearly and a rule or a technique agrees.",
  ai_shortlist:
    "Code ranks the runbooks that a rule, a technique or a shared tactic points to, by weighted score and by description. When code is confident, it decides. On a close call the AI chooses one of the top runbooks, or none, from their published text and the case's facts. When runbooks' Applies when conditions match, it chooses among those only. If it cannot answer, the weighted score decides.",
});

/** Rules' three paragraphs, as the popover has said them since Round 14. */
export const RULES_HOW_IT_WORKS: readonly string[] = [
  'The most specific match wins: a rule match beats a technique match, which beats other conditions. Then the higher priority, then the most conditions matched, then the newest published version.',
  'When nothing else matches, Generic incident (NIST 800-61) attaches as the fallback, if the fallback is on.',
  'Only published runbooks match. Drafts and runbooks in review never attach.',
];

export const OTHER_METHODS_HEADING = 'Other methods on this case';
export const OTHER_METHODS_CAPTION = 'What each method would choose now';
export const OTHER_METHODS_COLUMNS = ['Method', 'Would choose', 'Why'] as const;
export const OTHER_METHODS_LOADING = 'Loading other methods';
export const OTHER_METHODS_ERROR = 'What the other methods would choose could not be read.';

/** The honesty line for one case (9.3). */
export const CASE_HONESTY_LINE =
  'This case was created before rule names and techniques were recorded, so Weighted score, Similar description and AI picks from a shortlist see only its rule values here.';

/** One method's "Why" in Other methods on this case (9.3). */
export function otherMethodWhy(
  method: RunbookSelectionMethod,
  record: RunbookSelectionRecord,
  pick: { title: string; needsAi: boolean; explanation?: string | null; titleOf?: (id: string) => string },
): string {
  const posture = record.posture;
  const picked = posture === 'guides_agent' || posture === 'people_only';
  switch (method) {
    case 'rules':
      return picked && pick.explanation ? pick.explanation : 'No Applies when conditions match.';
    case 'scored':
      return picked
        ? `Score ${plainScore(record.score, record.bar)} for ${pick.title}.`
        : `Best score ${plainScore(record.score ?? 0, record.bar)}, under ${plainScore(record.bar)}.`;
    case 'similar':
      if (!picked) return `No runbook a rule or a technique points to reached ${scoreText(record.bar, 2)}.`;
      return typeof record.runner_up_score === 'number'
        ? `${scoreText(record.score, 2)} against ${scoreText(record.runner_up_score, 2)}.`
        : `${scoreText(record.score, 2)}; no other runbook came close.`;
    case 'ai_shortlist': {
      if (pick.needsAi) {
        const n = Math.max(2, record.ai?.shortlist?.length ?? 0);
        return `A close call between ${n.toLocaleString()} runbooks: the AI would be asked. Use Suggest a runbook in Start runbook to ask it.`;
      }
      if (record.ai?.outcome === 'reused' && pick.title) return `The AI chose ${pick.title} before the investigation.`;
      return `Code is confident: ${METHOD_LABEL[asMethod(record.decided_by ?? 'scored')]}.`;
    }
  }
}

// --------------------------------------------------------------------------- //
// 9.4 Compare methods
// --------------------------------------------------------------------------- //
export const COMPARE_TITLE = 'Compare methods';
export const COMPARE_CHANGES_NOTHING = 'Changes nothing.';
export const COMPARE_SUMMARY_CAPTION = 'What each method would choose';
export const COMPARE_LOADING = 'Comparing methods';
export const COMPARE_ERROR = 'Methods could not be compared.';
export const COMPARE_DIFF_HEADING = 'Where they differ';
export const COMPARE_DIFF_CAPTION = 'Cases where the methods choose differently';
export const COMPARE_CLOSE_CALL = 'Close call';
export const COMPARE_FIRST_50 = 'Showing the first 50.';
export const COMPARE_NO_DIFFERENCES = 'Every method chooses the same on these cases.';
export const COMPARE_NO_CASES = 'No case in the last 30 days to compare on.';
export const COMPARE_IN_USE = ' (in use)';
/** The draft's row in Compare when it is not the method saved (review RBS-X3). */
export const COMPARE_CHOSEN_NOT_SAVED = ' (chosen, not saved)';

export function compareColumns(inForce: RunbookSelectionMethod): readonly string[] {
  return ['Method', 'Guides the agent', 'For people only', 'Generic incident or none', `Same as ${METHOD_LABEL[inForce]}`, 'Model calls'];
}

/** AI picks' row in Compare: the close calls and, with `cost:view`, the estimate. */
export function compareModelCalls(closeCalls: number, cost: number | null | undefined, simulated: boolean): string {
  const calls = closeCalls === 1 ? '1 close call would ask the AI' : `${closeCalls.toLocaleString()} close calls would ask the AI`;
  if (typeof cost === 'number' && Number.isFinite(cost)) {
    const dollars = cost < 0.01 && cost > 0 ? cost.toFixed(4) : cost.toFixed(2);
    return `${calls}, about $${dollars}${simulated ? ' simulated' : ''}`;
  }
  return calls;
}

/** A difference cell: "{title}, for people only", "Close call", the title or "Generic incident or none". */
export function compareCell(pick: { title: string; posture: RunbookSelectionPosture; needs_ai?: boolean }): string {
  if (pick.needs_ai) return COMPARE_CLOSE_CALL;
  if (pick.posture === 'people_only') return `${pick.title}, for people only`;
  if (pick.posture === 'guides_agent') return pick.title;
  if (pick.posture === 'fallback') return pick.title || 'Generic incident';
  return 'No runbook';
}

// --------------------------------------------------------------------------- //
// 9.5 Match preview, 9.6 Editor
// --------------------------------------------------------------------------- //
export const PREVIEW_WITH = 'Preview with';

export function closeCallsLine(n: number): string {
  return `Close calls: ${n.toLocaleString()}`;
}

export const AI_PREVIEW_NOTE = 'AI picks from a shortlist is previewed without the AI: close calls are counted, not decided.';

export const RULES_PATTERN_HINT =
  'Start a value with pattern: to match rule names: * stands for any text, ? for one character, and case is ignored. For example pattern:LP QRadar: *brute force*. A pattern counts the same as an exact rule; give a runbook a higher priority to make it win.';

export const HEADER_TECHNIQUES_HINT =
  "With the selection method in force, the ATT&CK techniques in the runbook's header also choose the runbook, not only those in Applies when.";

export const PATTERN_LABEL = 'Pattern';
export const WARNINGS_HEADING = 'Worth checking';

// --------------------------------------------------------------------------- //
// 9.7 Trials, 9.8 Start runbook and Performance (the strip, the Summary chip and the inputs
// row are in case-line.ts)
// --------------------------------------------------------------------------- //
export function trialMethodLine(method: RunbookSelectionMethod): string {
  return `Cases are matched by ${METHOD_LABEL[method]}, the selection method when the trial started.`;
}

export function trialStartMethodLine(method: RunbookSelectionMethod): string {
  return `Cases are counted with the selection method in force, ${METHOD_LABEL[method]}.`;
}

/** Start runbook's Best match line (8.6): "Best match by Weighted score · score 0.51". */
export function bestMatchLine(record: Pick<RunbookSelectionRecord, 'method' | 'posture' | 'score'> & { bar?: number | null }): string {
  const method = asMethod(record.method);
  let line = `Best match by ${METHOD_LABEL[method]}`;
  if (method === 'scored' && typeof record.score === 'number') line += ` · score ${plainScore(record.score, record.bar)}`;
  if (record.posture === 'people_only') line += ', for people only';
  return line;
}

/** The Performance view's people-only line (9.8). */
export function peopleOnlyCount(n: number): string {
  return `${n.toLocaleString()} for people only`;
}

