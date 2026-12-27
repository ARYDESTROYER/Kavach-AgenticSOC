/**
 * A lead's actions (Round 20, HUNT SPEC 6.3): Promote (a case held for a person), Investigate
 * (a case investigated now, shown only with `cases:reinvestigate`), the three grades and Mark
 * benign (a suppression per method family, at the manage floor). Each write is one request;
 * each dialog is a `ConfirmDialog`. In Demo mode every write is disabled with the Demo reason
 * (the server refuses them too, `409 hunt_demo_readonly`), with no native title: the page's
 * one Demo notice explains (Round 21 UIG2-D10). On a desktop the actions are the Grade rail,
 * Promote and one More actions menu (Investigate, Mark benign; UIG2-D14); on a phone they sit
 * in one overflow menu (`compact`).
 *
 * A promoted lead keeps its case: Promote and Investigate are gone and the state says "Promoted
 * to case {n}" (the number is the operator's template, text). Mark benign stays for a lead that
 * is not promoted.
 */
import * as React from "react";
import { MoreHorizontal } from "lucide-react";
import { toast } from "sonner";

import {
  addHuntSuppression,
  gradeHuntLead,
  investigateHuntLead,
  promoteHuntLead,
} from "@/lib/api-hunts";
import { cn } from "@/lib/cn";
import { focusRing } from "@/lib/ui-recipes";
import type {
  HuntEntity,
  HuntGrade,
  HuntLeadRow,
  HuntLeadState,
  HuntMethodFamily,
} from "@/lib/types-hunts";
import { useOptionalAuth } from "@/soc/auth";
import { ConfirmDialog } from "@/soc/components/ConfirmDialog";
import { NumberField } from "@/soc/components/NumberField";
import {
  listPickableUsers,
  type PickableUser,
} from "@/soc/pages/CaseDetail.api";
import { useNavigateOptional } from "@/soc/router";
import { Button } from "@/ui/button";
import { Checkbox } from "@/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/ui/dropdown-menu";
import { Input } from "@/ui/input";
import { Label } from "@/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/ui/select";

import { useHuntGrants } from "./grants";
import { entityWords, writeErrorText } from "./parts";
import {
  DEMO_DISABLED_REASON,
  FAMILY_WORDS,
  GRADE_WORDS,
  methodFamily,
} from "./text";

/** What the actions need of a lead (a report lead or a Leads row). */
export interface LeadActionTarget {
  lead_id: string;
  entity: HuntEntity;
  pair?: HuntEntity | null;
  methods?: readonly string[];
  state?: HuntLeadState;
  grade?: HuntGrade | null;
  case_id?: string | null;
  case_number?: string | null;
}

/** A change a write made, for the caller to show at once (the frame follows). */
export interface LeadPatch {
  lead_id: string;
  state?: HuntLeadState;
  grade?: HuntGrade | null;
  case_id?: string | null;
  case_number?: string | null;
  suppressed_until?: string | null;
}

export interface LeadActionsProps {
  lead: LeadActionTarget;
  demo: boolean;
  /** The plan's default suppression length in days (30 by default). */
  suppressionDays?: number;
  onChanged?: (patch: LeadPatch) => void;
  /** One overflow menu (the phone layout). */
  compact?: boolean;
  /**
   * Say under the actions why they are off in Demo mode. A report's cards leave it to the
   * page's one Demo notice; the lead sheet, which covers that notice, says it.
   */
  demoReason?: boolean;
  className?: string;
}

const ME = "__me__";

/**
 * The grants each action needs (HUNT SPEC 4.3, 4.5), with the server's role floors while
 * role-based access is off (`grants.ts`).
 */
export function useLeadGrants() {
  const g = useHuntGrants();
  return {
    grade: g.run,
    promote: g.run && g.can("cases", "write"),
    investigate: g.investigate,
    assignOthers: g.can("cases", "assign"),
    suppress: g.manage,
  };
}

export function LeadActions({
  lead,
  demo,
  suppressionDays = 30,
  onChanged,
  compact = false,
  demoReason = true,
  className,
}: LeadActionsProps) {
  const grants = useLeadGrants();
  const navigate = useNavigateOptional();
  const auth = useOptionalAuth();
  const [busy, setBusy] = React.useState<string | null>(null);
  const [dialog, setDialog] = React.useState<
    "promote" | "investigate" | "benign" | null
  >(null);
  // Focus returns to the control that opened a dialog: the menu's trigger (the phone's
  // Actions menu, or the desktop's More actions for Investigate and Mark benign), else Promote.
  const menuRef = React.useRef<HTMLButtonElement>(null);
  const promoteRef = React.useRef<HTMLButtonElement>(null);
  const returnTo = (key: string) => (compact || key !== "promote" ? menuRef : promoteRef);
  const promoted = lead.state === "promoted";
  const subject = entityWords(lead.entity, lead.pair);

  const grade = async (g: HuntGrade) => {
    setBusy(`grade:${g}`);
    try {
      const row: HuntLeadRow = await gradeHuntLead(lead.lead_id, g);
      onChanged?.({
        lead_id: lead.lead_id,
        state: row.state,
        grade: row.grade ?? g,
      });
      toast.success(`Graded ${GRADE_WORDS[g]}.`);
    } catch (e) {
      toast.error(writeErrorText(e, "The grade could not be saved."));
    } finally {
      setBusy(null);
    }
  };

  const items: {
    key: string;
    label: string;
    run: () => void;
    show: boolean;
  }[] = [
    {
      key: "promote",
      label: "Promote",
      run: () => setDialog("promote"),
      show: grants.promote && !promoted,
    },
    {
      key: "investigate",
      label: "Investigate",
      run: () => setDialog("investigate"),
      show: grants.investigate && !promoted,
    },
    {
      key: "benign",
      label: "Mark benign",
      run: () => setDialog("benign"),
      show: grants.suppress && !promoted,
    },
  ];
  const anyAction = grants.grade || items.some((i) => i.show);
  if (!anyAction) return null;

  const dialogs = (
    <>
      <PromoteDialog
        open={dialog === "promote"}
        onOpenChange={(o) => setDialog(o ? "promote" : null)}
        lead={lead}
        subject={subject}
        canAssign={grants.assignOthers}
        me={auth?.username ?? ""}
        returnFocusRef={returnTo("promote")}
        onDone={(caseId, caseNumber, policyMatched, keptBy) => {
          onChanged?.({
            lead_id: lead.lead_id,
            state: "promoted",
            case_id: caseId,
            case_number: caseNumber,
          });
          // An open case someone else already owns keeps its owner; the lead joins it.
          const opened = keptBy
            ? `The lead joined case ${caseNumber || caseId}, which stays with ${keptBy}.`
            : `Case ${caseNumber || caseId} opened.`;
          const policy = policyMatched
            ? " A declared-benign policy matches these events. The case stays open because you opened it."
            : "";
          toast.success(`${opened}${policy}`, {
            action: {
              label: "Open case",
              onClick: () => navigate("case_manager", { caseId }),
            },
          });
        }}
      />
      <InvestigateDialog
        open={dialog === "investigate"}
        onOpenChange={(o) => setDialog(o ? "investigate" : null)}
        lead={lead}
        subject={subject}
        returnFocusRef={returnTo("investigate")}
        onDone={(caseId) => {
          onChanged?.({
            lead_id: lead.lead_id,
            state: "promoted",
            case_id: caseId,
          });
          toast.success(
            "The investigation started. Follow the AI run on the case.",
            {
              action: {
                label: "Open case",
                onClick: () => navigate("case_manager", { caseId }),
              },
            },
          );
        }}
      />
      <BenignDialog
        open={dialog === "benign"}
        onOpenChange={(o) => setDialog(o ? "benign" : null)}
        lead={lead}
        defaultDays={suppressionDays}
        returnFocusRef={returnTo("benign")}
        onDone={(until) =>
          onChanged?.({
            lead_id: lead.lead_id,
            state: "suppressed",
            suppressed_until: until,
          })
        }
      />
    </>
  );

  if (compact) {
    return (
      <div className={className} data-tour="hunt.lead-actions">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              ref={menuRef}
              type="button"
              variant="outline"
              size="sm"
              className="gap-1.5"
              aria-label={`Actions for the lead on ${subject}`}
            >
              <MoreHorizontal className="size-4" aria-hidden />
              Actions
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            {items
              .filter((i) => i.show)
              .map((i) => (
                <DropdownMenuItem
                  key={i.key}
                  disabled={demo || busy !== null}
                  onSelect={i.run}
                >
                  {i.label}
                </DropdownMenuItem>
              ))}
            {grants.grade ? (
              <>
                {items.some((i) => i.show) ? <DropdownMenuSeparator /> : null}
                <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
                  Grade
                </DropdownMenuLabel>
                {(Object.keys(GRADE_WORDS) as HuntGrade[]).map((g) => (
                  <DropdownMenuItem
                    key={g}
                    disabled={demo || busy !== null}
                    onSelect={() => void grade(g)}
                  >
                    {GRADE_WORDS[g]}
                    {lead.grade === g ? (
                      <span className="ml-auto text-xs text-muted-foreground">
                        Current
                      </span>
                    ) : null}
                  </DropdownMenuItem>
                ))}
              </>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
        {demo && demoReason ? (
          <p className="mt-1 text-xs text-muted-foreground">
            {DEMO_DISABLED_REASON}
          </p>
        ) : null}
        {dialogs}
      </div>
    );
  }

  // Desktop (Round 21 UIG2-D14): the Grade rail, Promote (outline: a list of many leads never
  // shows many filled buttons) and one More actions menu for the rarer Investigate and Mark
  // benign. In Demo every control is disabled, the menu trigger too; the page's Demo notice
  // explains, so no native title repeats it.
  const promote = items.find((i) => i.key === "promote" && i.show);
  const more = items.filter((i) => i.key !== "promote" && i.show);
  return (
    <div
      className={cn("flex flex-wrap items-center gap-2", className)}
      data-testid="lead-actions"
      data-tour="hunt.lead-actions"
    >
      {grants.grade ? (
        <div className="inline-flex items-center gap-2">
          <span className="text-xs text-muted-foreground" aria-hidden="true">
            Grade
          </span>
          <div
            role="group"
            aria-label="Grade this lead"
            className="inline-flex h-8 items-center gap-0.5 rounded-md border border-input p-0.5"
            data-testid="lead-grade-rail"
          >
            {(Object.keys(GRADE_WORDS) as HuntGrade[]).map((g) => (
              // Each segment is still a button: a grade is a write, not a value choice.
              <button
                key={g}
                type="button"
                aria-pressed={lead.grade === g}
                disabled={demo || busy !== null}
                className={cn(
                  "inline-flex h-7 items-center whitespace-nowrap rounded-sm px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground",
                  "aria-pressed:bg-accent/70 aria-pressed:text-foreground",
                  "forced-colors:aria-pressed:outline forced-colors:aria-pressed:outline-1 forced-colors:aria-pressed:-outline-offset-1",
                  "disabled:pointer-events-none disabled:opacity-50",
                  focusRing,
                )}
                onClick={() => void grade(g)}
              >
                {GRADE_WORDS[g]}
              </button>
            ))}
          </div>
        </div>
      ) : null}
      {promote ? (
        <Button
          ref={promoteRef}
          type="button"
          size="sm"
          variant="outline"
          disabled={demo || busy !== null}
          onClick={promote.run}
        >
          {promote.label}
        </Button>
      ) : null}
      {more.length ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              ref={menuRef}
              type="button"
              variant="outline"
              size="icon"
              className="size-8"
              aria-label={`More actions for the lead on ${subject}`}
              disabled={demo || busy !== null}
              data-testid="lead-more-actions"
            >
              <MoreHorizontal className="size-4" aria-hidden />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-48">
            {more.map((i) => (
              <DropdownMenuItem key={i.key} disabled={demo || busy !== null} onSelect={i.run}>
                {i.label}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
      {demo && demoReason ? (
        <p
          className="basis-full text-xs text-muted-foreground"
          data-testid="lead-actions-demo"
        >
          {DEMO_DISABLED_REASON}
        </p>
      ) : null}
      {dialogs}
    </div>
  );
}

/* ------------------------------------------------------------------ dialogs -- */

function PromoteDialog({
  open,
  onOpenChange,
  lead,
  subject,
  canAssign,
  me,
  returnFocusRef,
  onDone,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  lead: LeadActionTarget;
  subject: string;
  canAssign: boolean;
  me: string;
  returnFocusRef: React.RefObject<HTMLElement | null>;
  onDone: (
    caseId: string,
    caseNumber: string | null,
    policyMatched: boolean,
    keptBy: string | null,
  ) => void;
}) {
  const [assignee, setAssignee] = React.useState(ME);
  const [users, setUsers] = React.useState<PickableUser[]>([]);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  React.useEffect(() => {
    if (!open) return;
    setAssignee(ME);
    setError(null);
    if (canAssign)
      void listPickableUsers().then((u) =>
        setUsers(u.filter((x) => x.active !== false && x.username !== me)),
      );
  }, [open, canAssign, me]);
  const who =
    assignee === ME
      ? "you"
      : users.find((u) => u.username === assignee)?.display_name || assignee;
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={`Open a case for ${subject}?`}
      description={`The case is held for ${who} and is never investigated or closed automatically.`}
      confirmLabel="Open case"
      busy={busy}
      returnFocusRef={returnFocusRef}
      onConfirm={async () => {
        setBusy(true);
        setError(null);
        try {
          const res = await promoteHuntLead(
            lead.lead_id,
            assignee === ME ? null : assignee,
          );
          onOpenChange(false);
          onDone(
            res.case_id,
            res.case_number ?? null,
            Boolean(res.policy_matched),
            res.assignee_kept ? (res.assignee ?? null) : null,
          );
        } catch (e) {
          setError(writeErrorText(e, "The case could not be opened."));
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className="space-y-2">
        <Label htmlFor="hunt-promote-assignee">Assignee</Label>
        <Select value={assignee} onValueChange={setAssignee}>
          <SelectTrigger id="hunt-promote-assignee" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ME}>Me</SelectItem>
            {canAssign
              ? users.map((u) => (
                  <SelectItem key={u.username} value={u.username}>
                    {u.display_name
                      ? `${u.display_name} (${u.username})`
                      : u.username}
                  </SelectItem>
                ))
              : null}
          </SelectContent>
        </Select>
        {!canAssign ? (
          <p className="text-xs text-muted-foreground">
            Holding a case for someone else needs the permission to assign
            cases.
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="text-sm text-critical-text">
            {error}
          </p>
        ) : null}
      </div>
    </ConfirmDialog>
  );
}

function InvestigateDialog({
  open,
  onOpenChange,
  lead,
  subject,
  returnFocusRef,
  onDone,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  lead: LeadActionTarget;
  subject: string;
  returnFocusRef: React.RefObject<HTMLElement | null>;
  onDone: (caseId: string) => void;
}) {
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  React.useEffect(() => {
    if (open) setError(null);
  }, [open]);
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={`Open a case for ${subject} and investigate it now?`}
      description="The auto-close policy applies, as for any investigation a person starts."
      confirmLabel="Investigate"
      busy={busy}
      returnFocusRef={returnFocusRef}
      onConfirm={async () => {
        setBusy(true);
        setError(null);
        try {
          const res = await investigateHuntLead(lead.lead_id);
          onOpenChange(false);
          onDone(res.case_id);
        } catch (e) {
          setError(writeErrorText(e, "The investigation could not start."));
        } finally {
          setBusy(false);
        }
      }}
    >
      {error ? (
        <p role="alert" className="text-sm text-critical-text">
          {error}
        </p>
      ) : null}
    </ConfirmDialog>
  );
}

/** A reason may not hold `<` (the server refuses it) and is at most 120 characters. */
export function reasonProblem(reason: string): string | null {
  if (reason.length > 120) return "At most 120 characters.";
  if (reason.includes("<")) return 'A reason cannot contain "<".';
  return null;
}

function BenignDialog({
  open,
  onOpenChange,
  lead,
  defaultDays,
  returnFocusRef,
  onDone,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  lead: LeadActionTarget;
  defaultDays: number;
  returnFocusRef: React.RefObject<HTMLElement | null>;
  onDone: (until: string | null) => void;
}) {
  const families = React.useMemo(
    () =>
      Array.from(
        new Set((lead.methods ?? []).map(methodFamily)),
      ) as HuntMethodFamily[],
    [lead.methods],
  );
  const [chosen, setChosen] = React.useState<Set<HuntMethodFamily>>(
    () => new Set(families),
  );
  const [days, setDays] = React.useState(defaultDays);
  const [reason, setReason] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  React.useEffect(() => {
    if (!open) return;
    setChosen(new Set(families));
    setDays(defaultDays);
    setReason("");
    setError(null);
  }, [open, families, defaultDays]);
  const problem = reasonProblem(reason);
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={`Hide this lead from later reports for ${days} ${days === 1 ? "day" : "days"}?`}
      description="Each method you choose stops reporting this lead until the suppression ends. You can remove a suppression on the Leads tab."
      confirmLabel="Mark benign"
      busy={busy}
      returnFocusRef={returnFocusRef}
      onConfirm={async () => {
        if (problem || !chosen.size) {
          setError(problem ?? "Choose at least one method.");
          return;
        }
        setBusy(true);
        setError(null);
        let until: string | null = null;
        try {
          // One request per method family (HUNT-D: a suppression names one method).
          for (const method of families.filter((f) => chosen.has(f))) {
            const sup = await addHuntSuppression({
              lead_id: lead.lead_id,
              method,
              days,
              reason: reason.trim() || undefined,
            });
            if (!until || sup.expires_at > until) until = sup.expires_at;
          }
          onOpenChange(false);
          onDone(until);
          toast.success("The lead is hidden from later reports.");
        } catch (e) {
          setError(writeErrorText(e, "The suppression could not be saved."));
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className="space-y-4">
        {families.length > 1 ? (
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium text-foreground">
              Methods
            </legend>
            {families.map((f) => (
              <label key={f} className="flex items-center gap-2 text-sm">
                <Checkbox
                  checked={chosen.has(f)}
                  onCheckedChange={(v) =>
                    setChosen((prev) => {
                      const next = new Set(prev);
                      if (v === true) next.add(f);
                      else next.delete(f);
                      return next;
                    })
                  }
                />
                {FAMILY_WORDS[f]}
              </label>
            ))}
          </fieldset>
        ) : (
          <p className="text-sm text-muted-foreground">
            Method: {families.map((f) => FAMILY_WORDS[f]).join(", ")}
          </p>
        )}
        <NumberField
          label="Days"
          value={days}
          min={1}
          max={180}
          onChange={(v) => setDays(v)}
          unit="days"
        />
        <div className="space-y-1.5">
          <Label htmlFor="hunt-benign-reason">Reason (optional)</Label>
          <Input
            id="hunt-benign-reason"
            value={reason}
            maxLength={120}
            onChange={(e) => setReason(e.target.value)}
            aria-invalid={problem ? true : undefined}
          />
          {problem ? (
            <p className="text-xs text-critical-text">{problem}</p>
          ) : null}
        </div>
        {error ? (
          <p role="alert" className="text-sm text-critical-text">
            {error}
          </p>
        ) : null}
      </div>
    </ConfirmDialog>
  );
}
