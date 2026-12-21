/**
 * Round 19 (EVR, SPEC 5.3 and 4.14): the Event activity tools under a case's waiting card.
 *
 * An Event activity case is an open cluster of event records that no signal sent to an
 * investigation and nobody picked up. Three tools tune what happens to clusters like it,
 * one case and one rule at a time (review first, never in bulk):
 *
 * * **Suppress similar** (`cases:write`): drafts a pending suppression proposal from the
 *   case's single rule; a person approves it in Approvals before it applies.
 * * **Send this rule's event clusters to an investigation** (`settings:manage`, a
 *   single-rule case): puts the rule on the auto-forward allowlist. The confirm names the
 *   value and says it covers every source; the server refuses a value read from the default
 *   rule field (event.module), which names a module, not a detection rule (`rule_is_module`).
 *   When the triage read already says so (`ruleIsModule`), the action is not offered and a
 *   short note says why, and Suppress similar names the module, as the Logs explorer does.
 * * **Set asset criticality**: a link to the Settings asset editor.
 *
 * Both writes are audited by the server before anything is saved. The server's refusal
 * sentences and the rule are rendered as plain text (#9). Nothing here decides anything
 * (#3). Lazy: loaded only for an Event activity case.
 */
import * as React from 'react';
import { Gauge, ListPlus, ShieldOff } from 'lucide-react';

import {
  allowlistEventActivityRule,
  draftEventActivitySuppression,
  type EventActivityAllowlistResult,
  type EventActivitySuppressionResult,
} from '@/lib/api-events-routing';
import { errorMessage } from '@/lib/errorMessage';
import type { Case } from '@/lib/types';
import { Button } from '@/ui/button';
import { ConfirmDialog } from '@/soc/components/ConfirmDialog';
import { useAuth } from '@/soc/auth';
import { requestNavCountsRefresh } from '@/soc/nav-counts/count';
import { useNavigateOptional } from '@/soc/router';

export interface EventActivityActionsProps {
  caseRecord: Case;
  /**
   * The case's rule values name the module that logged the events (the triage read's
   * `rule_kind: module`), not a detection rule (the integration review DEMO-2).
   */
  ruleIsModule?: boolean;
  /**
   * The triage read that says whether the rule values name a module has not answered yet: the
   * allowlist action is shown disabled until it does, so a module's value is never offered
   * for the moment before the read lands (an older server that never says is not pending).
   */
  ruleKindPending?: boolean;
  /** Injectable for tests. */
  draftSuppression?: (caseId: string) => Promise<EventActivitySuppressionResult>;
  allowlistRule?: (caseId: string) => Promise<EventActivityAllowlistResult>;
}

type Pending = 'suppress' | 'allowlist' | null;
type Outcome = { kind: 'success' | 'error'; text: string; approvals?: boolean } | null;

/** The case's distinct rules (the server's check, mirrored: blanks dropped). */
export function caseRules(c: Pick<Case, 'rule_ids'>): string[] {
  return [...new Set((c.rule_ids ?? []).map((r) => String(r).trim()).filter(Boolean))];
}

/** The longest rule value the confirm quotes (a longer one is cut). */
const RULE_SHOWN_MAX = 120;

/**
 * The allowlist confirm (the integration review BE-SEAM-1): it names the value and how far it
 * reaches, since the allowlist applies to every source, and says a module is not added here.
 * The value is log-derived and rendered as text (#9).
 */
export function allowlistConfirmText(rule: string): string {
  const shown = rule.length > RULE_SHOWN_MAX ? `${rule.slice(0, RULE_SHOWN_MAX)}…` : rule;
  return (
    `Every event cluster whose rule value is "${shown}", from every source, will go to an investigation ` +
    'whatever its signals. A value from the default rule field (event.module) names the module that logged ' +
    'the events, not a detection rule, and is not added from here. You can remove a rule in Settings.'
  );
}

export function suppressConfirmText(ruleCount: number, module = false): string {
  const noun = module ? 'module' : 'rule';
  if (ruleCount === 1) {
    return `Draft a suppression proposal from this case's ${noun}? It covers the field and value most of its events share. A person approves it in Approvals before it applies.`;
  }
  return `This case's events come from ${ruleCount.toLocaleString('en-US')} ${noun}s. A suppression proposal needs a case whose events come from exactly one ${noun}.`;
}

/**
 * Why the allowlist action is not offered for a module (the integration review DEMO-2): the
 * server's refusal, said before the click.
 */
export const MODULE_NOTE =
  'These events carry no detection rule: their rule value names the module that logged them, so their clusters are not sent to an investigation from here. A module can be added to the allowlist in Settings.';

export const EventActivityActions: React.FC<EventActivityActionsProps> = ({
  caseRecord,
  ruleIsModule = false,
  ruleKindPending = false,
  draftSuppression = draftEventActivitySuppression,
  allowlistRule = allowlistEventActivityRule,
}) => {
  const { hasPermission } = useAuth();
  const navigate = useNavigateOptional();
  const rules = caseRules(caseRecord);
  const singleRule = rules.length === 1;
  const canSuppress = hasPermission('cases', 'write');
  const canManage = hasPermission('settings', 'manage');
  const offersAllowlist = canManage && singleRule && !ruleIsModule;
  const canAllowlist = offersAllowlist && !ruleKindPending;
  // Said only to a person who could otherwise have used the action.
  const moduleNote = canManage && ruleIsModule ? (
    <p className="text-xs text-muted-foreground" data-testid="event-activity-module-note">
      {MODULE_NOTE}
    </p>
  ) : null;
  const [pending, setPending] = React.useState<Pending>(null);
  const [busy, setBusy] = React.useState(false);
  const [outcome, setOutcome] = React.useState<Outcome>(null);
  const suppressRef = React.useRef<HTMLButtonElement | null>(null);
  const allowRef = React.useRef<HTMLButtonElement | null>(null);

  const run = React.useCallback(async () => {
    const action = pending;
    if (!action) return;
    setBusy(true);
    try {
      if (action === 'suppress') {
        await draftSuppression(caseRecord.case_id);
        // The navigation's Approvals count takes the new proposal at once (CON-9).
        requestNavCountsRefresh();
        setOutcome({ kind: 'success', text: 'Suppression proposal drafted. Review it in Approvals.', approvals: true });
      } else {
        const result = await allowlistRule(caseRecord.case_id);
        setOutcome({
          kind: 'success',
          text: result.added
            ? 'This rule is on the auto-forward allowlist now.'
            : 'This rule was already on the auto-forward allowlist.',
        });
      }
    } catch (error) {
      setOutcome({ kind: 'error', text: errorMessage(error, 'That did not work. Try again.') });
    } finally {
      setBusy(false);
      setPending(null);
    }
  }, [allowlistRule, caseRecord.case_id, draftSuppression, pending]);

  if (!canSuppress && !offersAllowlist) {
    return (
      <div className="space-y-1" data-testid="event-activity-actions">
        {moduleNote}
        <AssetLink onOpen={() => navigate('settings', { section: 'detection', anchor: 'detection-asset' })} />
      </div>
    );
  }

  return (
    <div className="space-y-2 border-t border-border/60 pt-2" data-testid="event-activity-actions">
      <p className="text-xs font-medium text-foreground">Tune event clusters like this</p>
      <div className="flex flex-col items-start gap-1">
        {canSuppress ? (
          <Button
            ref={suppressRef}
            variant="ghost"
            size="sm"
            className="h-7 justify-start gap-1.5 px-1.5 text-xs"
            onClick={() => {
              setOutcome(null);
              setPending('suppress');
            }}
          >
            <ShieldOff className="size-3.5" aria-hidden />
            Suppress similar
          </Button>
        ) : null}
        {offersAllowlist ? (
          <Button
            ref={allowRef}
            variant="ghost"
            size="sm"
            className="h-auto min-h-7 justify-start gap-1.5 whitespace-normal px-1.5 py-1 text-left text-xs"
            disabled={!canAllowlist}
            data-pending={ruleKindPending ? 'true' : undefined}
            onClick={() => {
              if (!canAllowlist) return;
              setOutcome(null);
              setPending('allowlist');
            }}
          >
            <ListPlus className="size-3.5 shrink-0" aria-hidden />
            Send this rule&apos;s event clusters to an investigation
          </Button>
        ) : null}
        <AssetLink onOpen={() => navigate('settings', { section: 'detection', anchor: 'detection-asset' })} />
      </div>
      {moduleNote}
      {outcome ? (
        <p
          role={outcome.kind === 'error' ? 'alert' : 'status'}
          className={outcome.kind === 'error' ? 'text-xs text-critical-text' : 'text-xs text-muted-foreground'}
          data-testid="event-activity-outcome"
        >
          {outcome.text}
          {outcome.approvals ? (
            <>
              {' '}
              <button
                type="button"
                className="rounded-sm font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => navigate('approvals')}
              >
                Open Approvals
              </button>
            </>
          ) : null}
        </p>
      ) : null}

      <ConfirmDialog
        open={pending === 'suppress'}
        onOpenChange={(open) => {
          if (!open && !busy) setPending(null);
        }}
        title="Suppress similar event clusters?"
        description={suppressConfirmText(rules.length, ruleIsModule)}
        confirmLabel="Draft proposal"
        hideConfirm={!singleRule}
        busy={busy}
        onConfirm={() => void run()}
        returnFocusRef={suppressRef}
      />
      <ConfirmDialog
        open={pending === 'allowlist'}
        onOpenChange={(open) => {
          if (!open && !busy) setPending(null);
        }}
        title="Send this rule's event clusters to an investigation?"
        description={allowlistConfirmText(rules[0] ?? '')}
        confirmLabel="Add to the allowlist"
        busy={busy}
        onConfirm={() => void run()}
        returnFocusRef={allowRef}
      />
    </div>
  );
};

function AssetLink({ onOpen }: { onOpen: () => void }) {
  return (
    <Button variant="ghost" size="sm" className="h-7 justify-start gap-1.5 px-1.5 text-xs" onClick={onOpen}>
      <Gauge className="size-3.5" aria-hidden />
      Set asset criticality
    </Button>
  );
}

export default EventActivityActions;
