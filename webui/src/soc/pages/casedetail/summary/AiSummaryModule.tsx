/**
 * The Summary's one block of prose, "AI summary" (Round 17; Round 18 adds the recommended
 * action as a pill, the logs the AI queried and its key findings): the model's own reading
 * of the case in at most three sentences (G17: never the code's decision text), clamped,
 * then while the case is open the recommended action, then "Logs queried" with the first
 * query the AI ran and how many events it matched.
 *
 * **Key findings** (critique 6.3) are the investigation's `evidence[]`: each finding's first
 * sentence with a mark (a glyph and the word, never colour alone) and, when it cites events,
 * an event-count chip that opens Evidence narrowed to them. The mark follows the verdict, so
 * a benign case never wears an alarm: on a true positive "Found" in the high tone, on a
 * needs-human case "Found" in the foreground, otherwise a neutral "Finding"; a ruled-out
 * check reads "Clear" on any verdict. One finding sits under the reading; two or more sit
 * beside it when the module is 48rem wide. They are the AI's, so the module's one AI tag
 * covers them.
 *
 * A case the AI did not assess says so, untagged, with its system summary in muted text. A
 * queued or running AI investigation adds one muted line in the words the queue and the
 * header use; the header's chip announces the run, so nothing here is a live region.
 *
 * SECURITY (#9): the reading, the recommendation, the findings, the query and the system
 * summary are UNTRUSTED model or case text, rendered as plain text nodes or inside an
 * InlineCode fence. Read only (#3).
 */
import { ArrowRight, CheckCircle2, Circle, Search, TriangleAlert } from 'lucide-react';

import type { Case, CaseRationale, Evidence, InvestigationView } from '@/lib/types';

import { cn } from '@/lib/cn';

import { InlineCode } from '@/soc/components/CodeBlock';
import { canonicalVerdict, isTerminalStatus } from '@/soc/components/outcome';
import { aiRunAccessibleText } from '@/soc/investigations/aiRunText';

import { aiAssessed, aiAssessmentText } from '../caseFacts';
import { leadSentences, normalizeSentence } from './model';
import { QUIET_LINK, SummaryLink, SummaryModule } from './SummaryModule';

/** The recommendation's label, the same words as the AI investigation tab's. */
export const RECOMMENDED_ACTION_LABEL = 'Recommended action';

/** At most this many findings show; the AI investigation tab holds them all. */
export const FINDINGS_MAX = 4;

/** The muted line under the title while an AI run is queued or running. */
export function aiRunLine(run: InvestigationView | null | undefined, assessed: boolean): string | null {
  const words = aiRunAccessibleText(run ?? null);
  if (!words) return null;
  return `${words}. ${assessed ? 'This summary is from the last completed run.' : 'Its reading appears here when it completes.'}`;
}

/** A finding the agent recorded as clean (a ruled-out check), the AI investigation's rule. */
const RULED_OUT_RE =
  /\b(no\s+(match|evidence|sign|indicat|hit|result)|not\s+(malicious|found|present|observed)|ruled\s+out|clean|benign|negative|nothing\s+(found|suspicious)|false\s+positive|cleared)\b/i;

/** How a finding is marked: found on a true positive, found on needs-human, a neutral finding, or clear. */
export type FindingTone = 'found_tp' | 'found' | 'finding' | 'clear';

/** The mark a finding takes on a case with this verdict (never an alarm on a benign case). */
export function findingTone(row: FindingRow, verdict: unknown): FindingTone {
  if (row.clear) return 'clear';
  const v = canonicalVerdict(verdict);
  if (v === 'TRUE_POSITIVE') return 'found_tp';
  if (v === 'NEEDS_HUMAN') return 'found';
  return 'finding';
}

const FINDING_MARK: Record<FindingTone, { word: string; ink: string; Icon: typeof Circle }> = {
  found_tp: { word: 'Found', ink: 'text-high-text', Icon: TriangleAlert },
  found: { word: 'Found', ink: 'text-foreground', Icon: TriangleAlert },
  finding: { word: 'Finding', ink: 'text-muted-foreground', Icon: Circle },
  clear: { word: 'Clear', ink: 'text-success-text', Icon: CheckCircle2 },
};

export interface FindingRow {
  key: string;
  lead: string;
  clear: boolean;
  eventIds: string[];
}

/** The investigation's findings as rows: the first sentence, Found or Clear, the cited events. */
export function findingRows(findings: readonly Evidence[] | null | undefined): FindingRow[] {
  return (findings ?? [])
    .filter((f) => f && typeof f.summary === 'string' && f.summary.trim())
    .map((f, i) => {
      const summary = f.summary.trim();
      const lead = leadSentences(summary, 1);
      return {
        key: `${i}`,
        lead,
        clear: RULED_OUT_RE.test(summary),
        eventIds: Array.from(new Set((f.event_ids ?? []).map(String).filter(Boolean))),
      };
    });
}

/** The first log query the AI ran and the number of events it matched, when recorded. */
export function logsQueried(rationale: CaseRationale | null | undefined): { query: string; matched: string; more: number } | null {
  const tools = Array.isArray(rationale?.tools) ? rationale.tools : [];
  const queries = tools.filter((t) => t && typeof t.query === 'string' && t.query.trim());
  if (!queries.length) return null;
  const first = queries[0];
  const summary = typeof first.summary === 'string' ? first.summary.trim() : '';
  const count = /(\d[\d,]*)\s+event\(s\)\s+matched/i.exec(summary)?.[1];
  const n = count ? Number(count.replace(/,/g, '')) : null;
  const matched = n !== null && Number.isFinite(n) ? `${n.toLocaleString('en-US')} event${n === 1 ? '' : 's'} matched` : '';
  return { query: first.query!.trim(), matched, more: queries.length - 1 };
}

export interface AiSummaryModuleProps {
  c: Case;
  rationale: CaseRationale | null;
  aiRun?: InvestigationView | null;
  onOpenInvestigation?: () => void;
  /** Open Evidence narrowed to a finding's cited events. */
  onShowEvents?: (eventIds: string[]) => void;
  className?: string;
}

export function AiSummaryModule({ c, rationale, aiRun = null, onOpenInvestigation, onShowEvents, className }: AiSummaryModuleProps) {
  const terminal = isTerminalStatus(c.status);
  const assessed = aiAssessed(c);
  const lead = leadSentences(aiAssessmentText(c, rationale));
  const recommended = (c.recommended_action || '').trim();
  // The summary and the recommendation sometimes say the same thing: it shows once.
  const sameAsLead = Boolean(recommended) && Boolean(lead) && normalizeSentence(recommended) === normalizeSentence(lead);
  const systemSummary = assessed ? '' : leadSentences(c.summary);
  const runLine = aiRunLine(aiRun, assessed);
  const showRecommended = assessed && !terminal && Boolean(recommended) && !sameAsLead;
  const logs = assessed ? logsQueried(rationale) : null;
  const findings = assessed ? findingRows(rationale?.evidence ?? c.evidence) : [];
  const shownFindings = findings.slice(0, FINDINGS_MAX);
  const moreFindings = findings.length - shownFindings.length;

  return (
    <SummaryModule
      id="ai-summary"
      // A case the AI did not assess carries no AI words and no AI tag (G17).
      title={assessed ? 'AI summary' : 'Summary'}
      provenance={assessed ? 'ai' : null}
      link={
        <SummaryLink onClick={onOpenInvestigation} shortcut="Alt+3" testId="summary-link-investigation">
          AI investigation
        </SummaryLink>
      }
      className={className}
    >
      <div className="@container/hero">
        <div
          className={cn(
            'grid gap-4',
            // One finding sits under the reading; a column of its own needs two or more.
            shownFindings.length > 1 && '@[48rem]/hero:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] @[48rem]/hero:gap-8',
          )}
        >
          <div className="min-w-0">
            {runLine ? (
              <p className="-mt-1 mb-2 text-xs text-muted-foreground" data-testid="summary-ai-run">
                {runLine}
              </p>
            ) : null}

            {assessed ? (
              <p
                data-testid="summary-ai-text"
                data-summary-value="quoted"
                className={cn(
                  // The Summary's one block of prose (D5): 16px medium, three sentences at most.
                  'line-clamp-[7] max-w-[44rem] text-base leading-relaxed @[30rem]/hero:line-clamp-5',
                  lead ? 'font-medium text-foreground' : 'text-muted-foreground',
                )}
                title={lead || undefined}
              >
                {/* UNTRUSTED model text: plain text. */}
                {lead || 'The AI has not written a summary for this case.'}
              </p>
            ) : (
              <div className="space-y-1.5" data-state="unavailable" data-testid="summary-ai-text">
                <p className="text-base text-foreground">
                  {terminal ? 'The AI did not assess this case.' : 'The AI has not assessed this case yet.'}
                </p>
                {systemSummary ? (
                  <p className="line-clamp-3 max-w-[42rem] text-sm text-muted-foreground" data-summary-value="quoted">
                    {/* UNTRUSTED system summary: plain text. */}
                    {systemSummary}
                  </p>
                ) : null}
              </div>
            )}

            {showRecommended ? (
              // The most actionable line on the page wraps (two lines at most), never cut to one.
              <p
                className="mt-3 inline-flex max-w-full items-start gap-2 rounded-2xl border border-primary/30 bg-primary/10 px-3 py-1.5 text-sm"
                data-testid="summary-recommended"
                title={recommended}
              >
                <ArrowRight className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden />
                <span className="line-clamp-2 min-w-0 whitespace-normal text-foreground">
                  <span className="font-medium">{RECOMMENDED_ACTION_LABEL}: </span>
                  {/* UNTRUSTED recommendation: plain text. */}
                  <span data-summary-value="quoted">{recommended}</span>
                </span>
              </p>
            ) : null}

            {logs ? (
              <p className="mt-3 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground" data-testid="summary-logs-queried">
                <Search className="size-3.5 shrink-0" aria-hidden />
                <span className="shrink-0">Logs queried</span>
                {/* UNTRUSTED query text: inside an InlineCode fence. */}
                <InlineCode className="min-w-0 max-w-full truncate text-xs" title={logs.query} data-summary-value="quoted">
                  {logs.query}
                </InlineCode>
                {logs.matched ? (
                  <span className="shrink-0 tabular-nums text-foreground" data-summary-value="count">
                    {logs.matched}
                  </span>
                ) : null}
                {logs.more > 0 ? (
                  <span className="shrink-0 tabular-nums" data-summary-value="count">
                    +{logs.more.toLocaleString('en-US')} more
                  </span>
                ) : null}
              </p>
            ) : null}
          </div>

          {shownFindings.length ? (
            <div
              className={cn(
                'min-w-0',
                shownFindings.length > 1 && '@[48rem]/hero:border-l @[48rem]/hero:border-border/60 @[48rem]/hero:pl-8',
              )}
              data-testid="summary-findings"
              data-findings-layout={shownFindings.length > 1 ? 'column' : 'inline'}
            >
              <p className="mb-2 text-xs font-medium text-muted-foreground">{shownFindings.length > 1 ? 'Key findings' : 'Key finding'}</p>
              <ul className="space-y-2">
                {shownFindings.map((f) => {
                  const tone = findingTone(f, c.verdict);
                  const { word, ink, Icon: Mark } = FINDING_MARK[tone];
                  const n = f.eventIds.length;
                  return (
                    <li key={f.key} className="flex min-w-0 items-start gap-2" data-finding={tone === 'clear' ? 'clear' : tone === 'finding' ? 'finding' : 'found'} data-finding-tone={tone}>
                      <span className={cn('mt-0.5 inline-flex shrink-0 items-center gap-1 text-xs font-medium', ink)}>
                        <Mark className={cn(tone === 'finding' ? 'size-2.5 fill-current' : 'size-3.5')} aria-hidden />
                        {word}
                      </span>
                      {/* UNTRUSTED model text: plain text. */}
                      <span className="min-w-0 flex-1 text-sm text-foreground" data-summary-value="quoted">
                        {f.lead}
                      </span>
                      {n > 0 ? (
                        onShowEvents ? (
                          <button
                            type="button"
                            onClick={() => onShowEvents(f.eventIds)}
                            className="inline-flex min-h-6 shrink-0 items-center rounded-full border border-border px-2 text-xs tabular-nums text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            aria-label={`${n.toLocaleString('en-US')} cited event${n === 1 ? '' : 's'}, show them on Evidence`}
                            data-testid="summary-finding-events"
                          >
                            <span data-summary-value="count">
                              {n.toLocaleString('en-US')} event{n === 1 ? '' : 's'}
                            </span>
                          </button>
                        ) : (
                          <span className="shrink-0 text-xs tabular-nums text-muted-foreground" data-summary-value="count">
                            {n.toLocaleString('en-US')} event{n === 1 ? '' : 's'}
                          </span>
                        )
                      ) : null}
                    </li>
                  );
                })}
              </ul>
              {moreFindings > 0 && onOpenInvestigation ? (
                <button type="button" onClick={onOpenInvestigation} className={cn(QUIET_LINK, 'mt-1 text-xs')}>
                  <span data-summary-value="count">+{moreFindings.toLocaleString('en-US')} more in AI investigation</span>
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
    </SummaryModule>
  );
}

export default AiSummaryModule;
