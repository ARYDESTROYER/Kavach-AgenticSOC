/**
 * CaseDetail: "Why" panel (Coupling-D split).
 *
 * The explainability tab: the deterministic decision summary, the agent's reasoning
 * excerpt, the knowledge it retrieved (RAG and runbook passages), the tools/queries it
 * ran, operator memory applied, enrichment, the runbook that guided the run, and MITRE
 * techniques.
 *
 * Round 14 (SPEC §4.10.9): the Published runbook the investigator received is shown as
 * "Runbook" with its version, consulted or selected only; a run from before Round 14
 * keeps its stored procedure id under "Older runbook".
 *
 * Round 15 (SPEC D8.5): it opens inside the Investigation tab's AI assessment ("Show full
 * assessment evidence"), so it is flat: sections divided by hairlines with plain h3
 * headings, no card inside the tab and no padding of its own.
 *
 * SECURITY (#9): every model/agent/log-derived string (reasoning, snippets, tool
 * output, enrichment values, selection reasons) is UNTRUSTED: rendered plain text or
 * inside <CodeBlock>. #3: read-only projection; it never decides or mutates the case.
 */
import * as React from 'react';
import {
  BookOpen,
  Brain,
  CheckCircle2,
  CircleDashed,
  GitBranch,
  Terminal,
  User,
  Wrench,
} from 'lucide-react';

import type { Case, CaseRationale } from '@/lib/types';
import { guidanceName, rationaleRunbook } from '@/soc/runbooks/run/provenance';
import { formatTimestamp, humanizeToken } from '@/lib/format';
import { cn } from '@/lib/cn';

import { Badge } from '@/ui/badge';
import { Alert, AlertTitle, AlertDescription } from '@/ui/alert';
import { LoadingState } from '@/design-system';

import { EmptyState } from '@/soc/components/EmptyState';
import { LoadError } from '@/soc/components/LoadError';
import { CodeBlock } from '@/soc/components/CodeBlock';
import { CaseStatus } from '@/soc/components/badges';
import { AiVerdictWord, ConfidenceFigure } from '@/soc/components/fact-words';

import { isRunbookSource } from './InvestigationInputs';

/** One flat section of the evidence: a hairline above it, no card (D8.5). */
const WhyBlock: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <section className="space-y-3 border-t border-border/60 pt-5 first:border-t-0 first:pt-0">{children}</section>
);

/** A section heading (h3, no icon, D8.5). */
const WhyHeading: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <h3 className="text-sm font-semibold text-foreground">{children}</h3>
);

function decisionByLabel(decisionBy?: string): { text: string; isHuman: boolean } {
  const d = (decisionBy || '').toLowerCase();
  const isHuman = d.includes('human') || d.includes('analyst') || d.includes('operator');
  return { text: decisionBy ? humanizeToken(decisionBy) : 'Automated pipeline', isHuman };
}

/**
 * The case's lifetime retrieval markers in words (Round 16 SPEC §4.5 WP14, research
 * data-visibility R15), so "unavailable" above is explained: whether the case's whole
 * retrieval history is recorded, and whether any retrieval has completed on it. Null when
 * the case carries neither marker.
 */
export function lifetimeRetrievalLine(c: Pick<Case, 'retrieval_history_status' | 'retrieval_observation_status'>): string | null {
  const history =
    c.retrieval_history_status === 'available'
      ? 'its full retrieval history is recorded'
      : c.retrieval_history_status === 'unavailable'
        ? 'its earlier retrieval history was not recorded'
        : '';
  const observed =
    c.retrieval_observation_status === 'measured'
      ? 'at least one retrieval completed'
      : c.retrieval_observation_status === 'not_measured'
        ? 'no retrieval has completed yet'
        : c.retrieval_observation_status === 'unavailable'
          ? 'whether a retrieval completed was not recorded'
          : '';
  const parts = [history, observed].filter(Boolean);
  return parts.length ? `Across this case: ${parts.join(', and ')}.` : null;
}

export const WhyPanel: React.FC<{
  c: Case;
  rationale: CaseRationale | null;
  loading: boolean;
  error: unknown;
  onRetry: () => void;
  /**
   * Omit the leading "Decision" summary card (verdict/status/decided-by + the
   * deterministic-decision Alert). Used by the merged InvestigationPanel, where the
   * pinned <DecisionCard> is the single authority for the decision lane (#3) so the
   * AI-assessment lane shows only reasoning / knowledge / tools / enrichment. Default
   * false → the standalone "Why" surface keeps the decision summary.
   */
  hideDecision?: boolean;
  /**
   * Omit the trailing MITRE ATT&CK card. Used by InvestigationPanel, where MITRE is
   * surfaced once (in the Threat / Overview lane) instead of repeated here. Default
   * false → the standalone surface keeps MITRE.
   */
  hideMitre?: boolean;
}> = ({ c, rationale, loading, error, onRetry, hideDecision = false, hideMitre = false }) => {
  if (loading) {
    return (
      <div>
        <LoadingState
          label="Loading decision rationale"
          description="Preparing reasoning, retrieved knowledge, and deterministic decision evidence."
          layout="panel"
          shape="panel"
        />
      </div>
    );
  }
  if (error) {
    return (
      <div>
        <LoadError error={error} title="Could not load decision rationale" onRetry={onRetry} />
      </div>
    );
  }
  if (!rationale) {
    return (
      <div>
        <EmptyState
          icon={Brain}
          title="No rationale recorded yet"
          description="The decision rationale appears after an investigation runs. It shows the agent's reasoning, the knowledge it retrieved, and the deterministic close / escalate decision."
        />
      </div>
    );
  }

  const r = rationale;
  const verdict = r.verdict ?? c.verdict;
  const confidence = typeof r.confidence === 'number' ? r.confidence : c.confidence;
  const status = r.status ?? c.status;
  const persona = r.persona ?? c.agent_persona;
  const procedure = r.procedure_provenance;
  const retrievalStatus = procedure?.retrieval_status ?? 'unavailable';
  const retrievalReason = procedure?.retrieval_reason ?? 'historical_provenance_missing';
  const procedurePersona = procedure?.persona;
  const procedurePlaybook = procedure?.playbook;
  const guidance = rationaleRunbook(r);
  const hasProcedureTrace = Boolean(
    procedurePersona?.selected_id ||
      procedurePlaybook?.selected_id ||
      guidance ||
      procedure?.consultation_path ||
      procedure?.retrieval_query_groups?.length,
  );
  const decision = decisionByLabel(r.decision_by ?? c.decision_by);

  const knowledge = r.knowledge || [];
  const runbooks = knowledge.filter((item) => isRunbookSource(item.source));
  const retrievedKnowledge = knowledge.filter((item) => !runbooks.includes(item));
  const tools = r.tools || [];
  const memory = (r.memory_used || []).filter((m) => (m || '').trim());
  const mitre = r.mitre || [];
  const enr = r.enrichment || null;
  // Only treat enrichment as present when it carries one of the fields the card
  // actually renders: a fail-open `{}` / `{asn: 5}` result is truthy but would
  // otherwise draw a heading-only card with an empty grid.
  const hasEnr =
    !!enr &&
    (typeof enr.reputation_score === 'number' ||
      typeof enr.is_malicious === 'boolean' ||
      !!enr.country);
  const playbook = r.playbook || null;
  const platformTuning = r.platform_tuning || [];

  return (
    <div className="space-y-5">
      {/* ------------------------------------------- decision summary */}
      {hideDecision ? null : (
        <WhyBlock>
          <WhyHeading>
            Decision
          </WhyHeading>
          <div className="flex flex-wrap items-center gap-2">
            {/* Round 21 (UIG1, SPEC 4.4.8): the AI verdict and its confidence as words and a
                figure; who decided and the persona keep their provenance chips. */}
            <AiVerdictWord verdict={verdict} labelled={false} />
            <CaseStatus status={status} />
            {typeof confidence === 'number' ? (
              <ConfidenceFigure confidence={confidence} suffix=" confidence" className="text-xs" />
            ) : null}
            <Badge variant={decision.isHuman ? 'success' : 'info'} className="gap-1">
              {decision.isHuman ? <User className="h-3 w-3" /> : <Brain className="h-3 w-3" />}
              Decided by {decision.text}
            </Badge>
            {persona && persona !== 'generalist' ? (
              <Badge variant="outline" className="gap-1">
                <User className="h-3 w-3" />
                Persona selected · {humanizeToken(persona)}
              </Badge>
            ) : null}
          </div>
          <Alert>
            <GitBranch className="h-4 w-4" />
            <AlertTitle>Deterministic decision</AlertTitle>
            {/* UNTRUSTED: plain text. */}
            <AlertDescription className="whitespace-pre-wrap">
              {r.decision_rationale
                ? r.decision_rationale
                : 'The close / escalate decision is made by deterministic code against the operator-configured auto-close policy, never by raw model output. No rationale string was recorded for this case.'}
            </AlertDescription>
          </Alert>
        </WhyBlock>
      )}

      {/* ------------------------------------------- agent reasoning */}
      <WhyBlock>
        <WhyHeading>
          Agent reasoning
        </WhyHeading>
        {r.reasoning && r.reasoning.trim() ? (
          /* UNTRUSTED: plain text. */
          <p className="whitespace-pre-wrap text-sm text-foreground/90">{r.reasoning}</p>
        ) : (
          <p className="text-sm text-muted-foreground">
            No reasoning excerpt was recorded for this investigation.
          </p>
        )}
      </WhyBlock>

      {/* -------------------------- selected vs actually consulted procedure */}
      {hasProcedureTrace ? (
        <WhyBlock>
          <WhyHeading>
            Investigation procedure
          </WhyHeading>
          <p className="text-xs leading-relaxed text-muted-foreground">
            Latest-run audit facts. Selection means the router chose an input;
            consultation means the investigator actually used it.
          </p>

          <div className="divide-y divide-border/60 border-y border-border/60">
            {procedurePersona?.selected_id ? (
              <div className="grid gap-2 py-3 sm:grid-cols-[8rem_minmax(0,1fr)_auto] sm:items-start">
                <div className="text-xs font-medium text-muted-foreground">
                  Persona
                </div>
                <div className="min-w-0">
                  <div className="break-all font-mono text-sm font-semibold text-foreground">
                    {procedurePersona.selected_id}
                  </div>
                  {procedurePersona.selection_reason ? (
                    <p className="mt-1 whitespace-pre-wrap text-xs leading-relaxed text-muted-foreground">
                      {procedurePersona.selection_reason}
                    </p>
                  ) : null}
                </div>
                <Badge
                  variant={procedurePersona.consulted ? 'success' : 'outline'}
                  className="w-fit gap-1"
                >
                  {procedurePersona.consulted ? (
                    <CheckCircle2 className="h-3 w-3" aria-hidden />
                  ) : (
                    <CircleDashed className="h-3 w-3" aria-hidden />
                  )}
                  {procedurePersona.consulted ? 'Consulted' : 'Selected only'}
                </Badge>
              </div>
            ) : null}

            {guidance ? (
              <div
                data-procedure="runbook"
                className="grid gap-2 py-3 sm:grid-cols-[8rem_minmax(0,1fr)_auto] sm:items-start"
              >
                <div className="text-xs font-medium text-muted-foreground">
                  Runbook
                </div>
                <div className="min-w-0">
                  {/* Published runbook title or id: plain text (#9). */}
                  <div className="break-words text-sm font-semibold text-foreground">
                    {guidance.consulted ? guidanceName(guidance) : guidance.title || guidance.selectedId}
                  </div>
                  {guidance.reason ? (
                    <p className="mt-1 whitespace-pre-wrap text-xs leading-relaxed text-muted-foreground">
                      {guidance.reason}
                    </p>
                  ) : null}
                </div>
                <Badge
                  variant={guidance.consulted ? 'success' : 'outline'}
                  className="w-fit gap-1"
                >
                  {guidance.consulted ? (
                    <CheckCircle2 className="h-3 w-3" aria-hidden />
                  ) : (
                    <CircleDashed className="h-3 w-3" aria-hidden />
                  )}
                  {guidance.consulted ? 'Consulted' : 'Selected only'}
                </Badge>
              </div>
            ) : procedurePlaybook?.selected_id ? (
              <div className="grid gap-2 py-3 sm:grid-cols-[8rem_minmax(0,1fr)_auto] sm:items-start">
                <div className="text-xs font-medium text-muted-foreground">
                  Older runbook
                </div>
                <div className="min-w-0">
                  <div className="break-all font-mono text-sm font-semibold text-foreground">
                    {procedurePlaybook.selected_id}
                  </div>
                  {procedurePlaybook.selection_reason ? (
                    <p className="mt-1 whitespace-pre-wrap text-xs leading-relaxed text-muted-foreground">
                      {procedurePlaybook.selection_reason}
                    </p>
                  ) : null}
                </div>
                <Badge
                  variant={procedurePlaybook.consulted ? 'success' : 'outline'}
                  className="w-fit gap-1"
                >
                  {procedurePlaybook.consulted ? (
                    <CheckCircle2 className="h-3 w-3" aria-hidden />
                  ) : (
                    <CircleDashed className="h-3 w-3" aria-hidden />
                  )}
                  {procedurePlaybook.consulted ? 'Consulted' : 'Selected only'}
                </Badge>
              </div>
            ) : null}

            {procedure?.consultation_path ? (
              <div className="grid gap-2 py-3 sm:grid-cols-[8rem_minmax(0,1fr)]">
                <div className="text-xs font-medium text-muted-foreground">
                  Execution path
                </div>
                <div className="font-mono text-sm text-foreground">
                  {procedure.consultation_path}
                </div>
              </div>
            ) : null}
          </div>

          {procedure?.retrieval_query_groups?.length ? (
            <div className="mt-4 space-y-3">
              <h4 className="text-xs font-medium text-muted-foreground">
                Retrieval queries issued
              </h4>
              {procedure.retrieval_query_groups.map((queryGroup, index) => (
                <div key={`${queryGroup.group}-${index}`}>
                  <Badge variant="outline" className="mb-1.5 font-mono">
                    {queryGroup.group || `query-${index + 1}`}
                  </Badge>
                  {queryGroup.query ? (
                    <CodeBlock
                      value={queryGroup.query}
                      wrap
                      copyable
                      maxHeightClassName="max-h-32"
                    />
                  ) : (
                    <p className="text-xs text-muted-foreground">Query text was not recorded.</p>
                  )}
                </div>
              ))}
            </div>
          ) : null}
        </WhyBlock>
      ) : null}

      {/* ------------------------------------------- knowledge references */}
      <WhyBlock>
        <WhyHeading>
          Knowledge references
        </WhyHeading>
        <p className="text-xs text-muted-foreground">
          Reference excerpts retrieved through RAG. Runbook passages are identified
          separately; the runbook whose guidance the run received is shown above.
        </p>
        {lifetimeRetrievalLine(c) ? (
          <p className="text-xs text-muted-foreground" data-testid="why-lifetime-retrieval">
            {lifetimeRetrievalLine(c)}
          </p>
        ) : null}
        {knowledge.length === 0 ? (
          <EmptyState
            icon={BookOpen}
            compact
            title={
              retrievalStatus === 'measured'
                ? 'No references matched'
                : retrievalStatus === 'not_attempted'
                  ? 'Knowledge retrieval was not run'
                  : 'Retrieval history unavailable'
            }
            description={
              retrievalStatus === 'measured'
                ? 'The instrumented retrieval completed and returned no knowledge or runbook references. This is a measured zero.'
                : retrievalStatus === 'not_attempted'
                  ? `This investigation path did not run knowledge retrieval${
                      retrievalReason ? ` (${humanizeToken(retrievalReason)})` : ''
                    }. It is not counted as a zero.`
                  : 'Reliable latest-run retrieval telemetry was not recorded for this case. Missing history is unavailable, never counted as zero.'
            }
          />
        ) : (
          <div className="space-y-5">
            {retrievalStatus !== 'measured' ? (
              <Alert>
                <CircleDashed className="h-4 w-4" />
                <AlertTitle>
                  {retrievalStatus === 'not_attempted'
                    ? 'Retrieval was not run for this path'
                    : 'Retrieval history incomplete'}
                </AlertTitle>
                <AlertDescription>
                  {retrievalStatus === 'not_attempted'
                    ? 'Stored references can be displayed, but they are not evidence of a retrieval attempt on this latest path.'
                    : 'Stored references can be displayed, but complete latest-run retrieval telemetry is unavailable. They are excluded from reference-coverage calculations rather than treated as a measured result.'}
                </AlertDescription>
              </Alert>
            ) : null}
            {[
              { label: 'Knowledge', items: retrievedKnowledge },
              { label: 'Runbook references', items: runbooks },
            ].map((group) =>
              group.items.length ? (
                <div key={group.label} className="space-y-3">
                  <h4 className="text-xs font-medium text-muted-foreground">
                    {group.label}
                  </h4>
                  {group.items.map((k, i) => (
                    <div key={`${group.label}-${i}`} className="border-t border-border/60 pt-3 first:border-t-0 first:pt-0">
                      <Badge variant="info" className="mb-2 gap-1">
                        <BookOpen className="h-3 w-3" />
                        {/* humanizeToken('') returns the DASH glyph (truthy), so guard the
                            empty source explicitly to hit the 'Knowledge' fallback. */}
                        {k.source ? humanizeToken(k.source) : 'Knowledge reference'}
                      </Badge>
                      {k.snippet ? (
                        /* UNTRUSTED: inside CodeBlock fence. */
                        <CodeBlock value={k.snippet} wrap copyable maxHeightClassName="max-h-40" />
                      ) : null}
                      {k.document_id || typeof k.score === 'number' || k.query_groups?.length ? (
                        <dl className="mt-3 flex flex-wrap gap-x-5 gap-y-2 border-t border-border/60 pt-3 text-xs">
                          {k.document_id ? (
                            <div className="min-w-0">
                              <dt className="text-muted-foreground">Document</dt>
                              <dd className="break-all font-mono text-foreground">
                                {k.document_id}
                                {k.revision !== null && k.revision !== undefined
                                  ? ` · rev ${k.revision}`
                                  : ''}
                              </dd>
                            </div>
                          ) : null}
                          {typeof k.score === 'number' ? (
                            <div>
                              <dt className="text-muted-foreground">Retrieval score</dt>
                              <dd className="font-mono text-foreground">{k.score.toFixed(3)}</dd>
                            </div>
                          ) : null}
                          {k.query_groups?.length ? (
                            <div>
                              <dt className="text-muted-foreground">Returned by</dt>
                              <dd className="font-mono text-foreground">
                                {k.query_groups.join(', ')}
                              </dd>
                            </div>
                          ) : null}
                        </dl>
                      ) : null}
                    </div>
                  ))}
                </div>
              ) : null,
            )}
          </div>
        )}
      </WhyBlock>

      {/* ------------------------------------------- commands the agent ran */}
      <WhyBlock>
        <WhyHeading>
          Commands the agent ran
        </WhyHeading>
        <p className="text-xs text-muted-foreground">
          The tools / read-only queries the investigator invoked to gather evidence.
        </p>
        {tools.length === 0 ? (
          <EmptyState
            icon={Terminal}
            compact
            title="No tools were invoked"
            description="This case reached its verdict without running any investigation tools."
          />
        ) : (
          <div className="space-y-3">
            {tools.map((t, i) => (
              <div key={i} className="border-t border-border/60 pt-3 first:border-t-0 first:pt-0">
                <Badge variant="info" className="mb-2 gap-1">
                  <Wrench className="h-3 w-3" />
                  {t.tool || `Tool ${i + 1}`}
                </Badge>
                {t.query ? (
                  <CodeBlock value={t.query} wrap copyable maxHeightClassName="max-h-40" />
                ) : null}
                {t.summary ? (
                  /* UNTRUSTED: plain text. */
                  <p className="mt-2 whitespace-pre-wrap text-xs text-muted-foreground">
                    {t.summary}
                  </p>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </WhyBlock>

      {/* ------------------------------------------- operator memory */}
      {memory.length ? (
        <WhyBlock>
          <WhyHeading>
            Operator memory consulted
          </WhyHeading>
          <p className="text-xs text-muted-foreground">
            Approved operator facts supplied as trusted context to this investigation.
          </p>
          <ul className="space-y-2">
            {memory.map((m, i) => (
              <li key={i} className="flex items-start gap-2 text-sm">
                <Badge variant="medium" className="shrink-0 gap-1">
                  <Brain className="h-3 w-3" /> Memory
                </Badge>
                {/* UNTRUSTED: plain text. */}
                <span className="whitespace-pre-wrap text-foreground/90">{m}</span>
              </li>
            ))}
          </ul>
        </WhyBlock>
      ) : null}

      {/* ------------------------------- deterministic platform tuning */}
      {platformTuning.length ? (
        <WhyBlock>
          <WhyHeading>
            Threshold tuning applied to this path
          </WhyHeading>
          <p className="text-xs leading-relaxed text-muted-foreground">
            This case traversed a detection threshold previously adjusted by Agentic SOC
            auto-tuning. This is threshold tuning, not model fine-tuning, and it does not
            make the final close / escalate decision.
          </p>
          <div className="divide-y divide-border/60 border-y border-border/60">
            {platformTuning.map((record, index) => {
              const target =
                record.target === 'correlation_n'
                  ? 'Correlation threshold'
                  : record.target === 'severity_floor'
                    ? 'Severity floor'
                    : humanizeToken(record.target);
              const hasValues =
                typeof record.before === 'number' && typeof record.after === 'number';
              return (
                <div key={record.record_id || `${record.target}-${record.rule_id}-${index}`} className="py-4 first:pt-3 last:pb-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="text-sm font-semibold text-foreground">{target}</div>
                      <div className="mt-1 font-mono text-xs text-muted-foreground">
                        {record.rule_id || 'Scope not recorded'}
                      </div>
                    </div>
                    {hasValues ? (
                      <Badge variant="outline" className="font-mono">
                        {record.before} → {record.after}
                      </Badge>
                    ) : null}
                  </div>
                  {record.rationale ? (
                    <p className="mt-3 whitespace-pre-wrap text-sm leading-relaxed text-foreground/90">
                      {record.rationale}
                    </p>
                  ) : null}
                  {record.applied_at ? (
                    <p className="mt-2 text-xs text-muted-foreground">
                      Applied {formatTimestamp(record.applied_at)}
                    </p>
                  ) : null}
                </div>
              );
            })}
          </div>
        </WhyBlock>
      ) : null}

      {/* ------------------------------- enrichment + a run from before Round 14 */}
      {hasEnr || (!guidance && playbook && playbook.id && playbook.consulted === true) ? (
        <div className="grid gap-5 @[40rem]/investigation:grid-cols-2">
          {hasEnr && enr ? (
            <WhyBlock>
              <WhyHeading>
                Enrichment
              </WhyHeading>
              <div className="grid grid-cols-2 gap-3">
                {typeof enr.reputation_score === 'number' ? (
                  <div className="rounded-md bg-muted/40 px-3 py-2">
                    <div className="text-xs text-muted-foreground">Reputation score</div>
                    <div className="mt-0.5 text-base font-semibold text-foreground">
                      {Math.round(enr.reputation_score)}
                    </div>
                  </div>
                ) : null}
                {typeof enr.is_malicious === 'boolean' ? (
                  <div className="rounded-md bg-muted/40 px-3 py-2">
                    <div className="text-xs text-muted-foreground">Threat verdict</div>
                    <div
                      className={cn(
                        'mt-0.5 text-base font-semibold',
                        enr.is_malicious ? 'text-critical' : 'text-success',
                      )}
                    >
                      {enr.is_malicious ? 'Malicious' : 'Clean'}
                    </div>
                  </div>
                ) : null}
                {enr.country ? (
                  <div className="rounded-md bg-muted/40 px-3 py-2">
                    <div className="text-xs text-muted-foreground">Country</div>
                    {/* UNTRUSTED: plain text. */}
                    <div className="mt-0.5 text-base font-semibold text-foreground">{enr.country}</div>
                  </div>
                ) : null}
              </div>
            </WhyBlock>
          ) : null}
          {!guidance && playbook && playbook.id && playbook.consulted === true ? (
            <WhyBlock>
              <WhyHeading>
                Older runbook consulted
              </WhyHeading>
              <Badge variant="info" className="font-mono">
                {playbook.id}{playbook.version ? ` · v${playbook.version}` : ''}
              </Badge>
              {playbook.reason ? (
                /* UNTRUSTED: plain text. */
                <p className="mt-2 whitespace-pre-wrap text-sm text-muted-foreground">
                  {playbook.reason}
                </p>
              ) : null}
            </WhyBlock>
          ) : null}
        </div>
      ) : null}

      {/* ------------------------------------------- MITRE */}
      {!hideMitre && mitre.length ? (
        <WhyBlock>
          <WhyHeading>
            MITRE ATT&amp;CK techniques
          </WhyHeading>
          <div className="flex flex-wrap gap-2">
            {mitre.map((m, i) => (
              <Badge key={`${m}-${i}`} variant="outline" className="font-mono">
                {m}
              </Badge>
            ))}
          </div>
        </WhyBlock>
      ) : null}
    </div>
  );
};

export default WhyPanel;
