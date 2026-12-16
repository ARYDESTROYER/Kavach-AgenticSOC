/**
 * Which answer a step question names (Round 12, kept apart from the step inspector in
 * Round 20 CHATUI so the transcript reads it without loading the inspector, which loads
 * on the first Inspect).
 */
import { displayText } from '../stream-events';

/** The longest quote of the answer's question a step question carries. */
const QUESTION_QUOTE_CHARS = 120;

/** The quote a step question names its answer by: display-normalised, one line, bounded. */
export function answerQuote(question: string | null | undefined): string {
  return displayText(question ?? '', QUESTION_QUOTE_CHARS);
}

/**
 * For each answer of a thread (the question it replied to, `null` for none), how recent it
 * is among the answers whose question QUOTES the same (`answerQuote`): 0 when the quote is
 * unique or unknown, 1 for the latest of several, 2 for the one before it, and so on.
 * "Ask again", a repeated follow-up chip or clarify pick asks the identical question, and
 * the quote alone would then name the wrong answer. Counted from the newest, so older
 * answers that are not loaded, or that the model reads only as a summary, never shift it.
 */
export function answerRecencies(questions: ReadonlyArray<string | null | undefined>): number[] {
  const quotes = questions.map((question) => answerQuote(question));
  const totals = new Map<string, number>();
  for (const quote of quotes) if (quote) totals.set(quote, (totals.get(quote) ?? 0) + 1);
  const ranks = new Map<string, number>();
  const out = quotes.map(() => 0);
  for (let i = quotes.length - 1; i >= 0; i -= 1) {
    const quote = quotes[i];
    if (!quote || (totals.get(quote) ?? 0) < 2) continue;
    const rank = (ranks.get(quote) ?? 0) + 1;
    ranks.set(quote, rank);
    out[i] = rank;
  }
  return out;
}

const RECENCY_WORDS = ['', 'latest', 'second most recent', 'third most recent', 'fourth most recent', 'fifth most recent'];

/** "latest", "second most recent" … "12th most recent" (`answerRecencies` ranks). */
export function recencyWords(rank: number): string {
  if (!Number.isInteger(rank) || rank < 1) return '';
  if (rank < RECENCY_WORDS.length) return RECENCY_WORDS[rank];
  const tens = rank % 100;
  const suffix = tens >= 11 && tens <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][rank % 10] ?? 'th');
  return `${rank}${suffix} most recent`;
}
