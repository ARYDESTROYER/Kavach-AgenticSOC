/**
 * The runbook editor (Round 14, SPEC §4.10.12, C11 A): `#/runbooks?id=<id>` and
 * `#/runbooks?id=new`. A header with the governance strip and the actions of the runbook's
 * state, Applies when as chips, then three views of the same runbook: Edit (an outline of
 * phases and steps, and the selected step's form), Preview as analyst and Source (the
 * Markdown). "Which cases would this match?" is a side column from 1680px and a sheet below.
 *
 * Writes go through the runbook API with `expected_revision`; Publish also sends the
 * reviewed version's `content_hash`, so what is published is exactly what was reviewed.
 * The server is the authority on every rule: live validation shows its issues beside their
 * fields and in a summary under the outline (a new runbook shows an issue only once its
 * field was left or a save was tried, and its summary only after a save was tried, F17); an
 * issue found on text that has since changed is not shown. A save conflict keeps the local
 * edit in the Source view until the person reloads; Reload then loads the other person's
 * version and keeps the person's own as a labelled copy to take back what they still need.
 * Built-ins, retired runbooks, Demo Mode and viewers without `runbooks:manage` read only; a
 * retired runbook shows its retired version with Restore for a publisher, and a viewer who
 * cannot create runbooks gets a plain refusal at `?id=new`.
 *
 * Edits never get lost under a write: a response replaces the working copy only when the
 * person did not change it while the request ran, and the actions that would replace unsaved
 * edits (Mark reviewed, Retire, Send back, Restore a version) wait until they are saved.
 * Focus follows each outcome: to the problems after a refused save, to Reload after a
 * conflict, to the heading when the control that was used is gone, and every sheet and
 * dialog gives focus back to the control that opened it.
 *
 * Every stored value (titles, names, case titles) renders as plain text (#9).
 */
import * as React from 'react';
import { toast } from 'sonner';
import { Copy, Download, FlaskConical, History as HistoryIcon, MoreHorizontal, RotateCcw, Send, Square, Trash2 } from 'lucide-react';

import { Callout } from '@/design-system/callout';
import { Panel } from '@/design-system/panel';
import { api } from '@/lib/api';
import { copyText } from '@/lib/clipboard';
import {
  createRunbook,
  discardRunbookDraft,
  duplicateRunbook,
  exportRunbookMarkdown,
  getRunbookDetail,
  getRunbookVersion,
  markRunbookReviewed,
  previewRunbookMatch,
  publishRunbook,
  rejectRunbook,
  restoreRunbook,
  restoreRunbookVersionAsDraft,
  retireRunbook,
  returnRunbookToTrial,
  saveRunbookDraft,
  startRunbookTrial,
  stopRunbookTrial,
  submitRunbookForReview,
  validateRunbook,
} from '@/lib/api-runbooks';
import { downloadBlob } from '@/lib/download-blob';
import { humanizeAge } from '@/lib/format';
import type { Case } from '@/lib/types';
import type { NavOpts } from '@/soc/nav-types';
import type {
  MatchPreview,
  PhaseId,
  RunbookDefinition,
  RunbookDetail,
  RunbookIssue,
  RunbookSelectionMethod,
  RunbookSummary,
  RunbookTemplateValue,
  RunbookVersionDoc,
  StepKind,
} from '@/lib/types-runbooks';
import { useOptionalAuth } from '@/soc/auth';
import { Unauthorized, useCan } from '@/soc/components/Can';
import { cn } from '@/lib/cn';
import { ConfirmDialog } from '@/soc/components/ConfirmDialog';
import { DemoNotice } from '@/soc/components/DemoNotice';
import { EmptyState } from '@/soc/components/EmptyState';
import { LoadError } from '@/soc/components/LoadError';
import { PageHeader } from '@/soc/components/PageHeader';
import { SegmentedControl } from '@/soc/components/SegmentedControl';
import { useDemo } from '@/soc/demo';
import { useUnsavedChanges } from '@/soc/hooks/useDirtyDraft';
import { useLiveAnnouncer } from '@/soc/hooks/useLiveAnnouncer';
import { useMediaQuery } from '@/soc/hooks/useMediaQuery';
import { useRouteLinkClick } from '@/soc/route-link';
import { useNavigationBlocker } from '@/soc/router';
import { Button } from '@/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/ui/dropdown-menu';
import { Label } from '@/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/select';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/ui/sheet';
import { Textarea } from '@/ui/textarea';

import { ReadOnlyNote } from '../shared/chips';
import { isCaseFiguresHidden, runbookFailure, type RunbookApiFailure } from '../shared/errors';
import { PHASE_LABEL, RUNBOOK_LIMITS } from '../shared/labels';
import { AnalystPreview, type CaseValues } from './AnalystPreview';
import { AppliesWhenEditor, type CriteriaSuggestions } from './AppliesWhenEditor';
import { DetailsForm } from './DetailsForm';
import {
  addPhase,
  addStep,
  blankDefinition,
  currentIssues,
  fieldKey,
  mergeIssues,
  moveStep,
  moveStepBefore,
  placeIssues,
  removeStep,
  runbookIdFromTitle,
  sameDefinition,
  stepNumber,
  stepsWithIssues,
  visibleIssues,
  type KindFields,
  type PlacedIssue,
} from './draft';
import { focusField } from './fieldIds';
import { GovernanceStrip, who } from './GovernanceStrip';
import { HistorySheet } from './HistorySheet';
import { ISSUES_HEADING_ID, IssuesSummary, WarningsSummary, problemsLabel } from './IssuesSummary';
import { asMethod } from '@/soc/runbooks/selection/method-words';
import { exportRunbookMarkdown as exportMarkdown, parseRunbookMarkdown } from './markdown';
import { MatchColumn, MatchResults, MatchSummaryButton, type MatchPanelState } from './MatchPanel';
import { DETAILS_ID, Outline } from './Outline';
import { SourceView } from './SourceView';
import { StepForm } from './StepForm';
import { PublishFromTrialDialog, StartTrialDialog, StopTrialDialog } from '../trial/TrialDialogs';
import { MoveBackDialog, type MoveBackRequest } from '../trial/MoveBackDialog';
import { TrialChooser } from '../trial/TrialChooser';
import {
  DEMO_RUNBOOKS_TEXT,
  DEMO_TRIAL_EDIT_TEXT,
  NO_CASES_TRIAL_TEXT,
  RETIRE_NONE_LIVE_TEXT,
  SAVE_THEN_TRIAL_TEXT,
  TRIAL_SCOPE_TEXT,
  TRIAL_TABS,
  meanwhileSentence,
  trialHistoryLines,
  type TrialTab,
} from '../trial/text';
import { useTrialView } from '../trial/useTrialView';
import { formatDay } from '../shared/dates';
import { trialAffordance } from './trialAffordance';
import { RegionLoadingState } from '@/soc/components/RegionLoadingState';

/** The Trial view (Round 17) is its own lazy chunk inside the Runbooks chunk. */
const TrialPanel = React.lazy(() => import('../trial/TrialPanel'));
/** Round 19: the Performance view, its own lazy chunk. */
const PerformancePanel = React.lazy(() => import('../performance/PerformancePanel'));

export type EditorView = 'edit' | 'preview' | 'source' | 'trial' | 'performance';

/** The number of criteria an Applies when holds (each present criterion counts once). */
export function conditionCount(a: RunbookDefinition['applies_when']): number {
  let n = 0;
  for (const list of [a.rule_ids, a.mitre, a.entity_types, a.sources, a.verdicts, a.statuses, a.any_tags]) if (list.length) n += 1;
  if (a.severity_at_least) n += 1;
  if (a.min_event_count != null) n += 1;
  if (a.always) n += 1;
  return n;
}

/** Focus the first heading of a region once it shows (a lazy view may still be loading). */
function focusFirstHeading(selector: string, tries = 40): void {
  const el = document.querySelector<HTMLElement>(`${selector} :is(h2, h3)`);
  if (el) {
    if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '-1');
    el.focus();
    return;
  }
  if (tries > 0) window.setTimeout(() => focusFirstHeading(selector, tries - 1), 50);
}

/**
 * Edits typed while a create ran. The create saved what it sent, so the new runbook's own
 * page opens with these as unsaved changes rather than losing them.
 */
export interface RunbookCarriedEdits {
  /** The working copy, under the created runbook's id. */
  definition: RunbookDefinition;
  /** The Markdown, when the person was editing it in Source and it differs from what was sent. */
  source: string | null;
  /** The step (or Details) the person was on. */
  selected: string;
}

export interface RunbookEditorProps {
  /** The runbook id, or `new`. */
  runbookId: string;
  /** A detail already in hand (the response of a create or duplicate), to skip a read. */
  initialDetail?: RunbookDetail | null;
  /** Edits typed while the create that made this runbook ran: the page opens with them unsaved. */
  initialEdits?: RunbookCarriedEdits | null;
  /** A new runbook starts with this rule in Applies when ("Create a runbook" for a rule). */
  seedRule?: string | null;
  /** The library, for id suggestions and the criteria pickers. */
  library: RunbookSummary[];
  /** Rules seen recently, for the rule picker (from the metrics read). */
  recentRules?: string[];
  onOpenRunbook: (id: string, detail?: RunbookDetail, edits?: RunbookCarriedEdits) => void;
  onBackToLibrary: () => void;
  /**
   * This view replaced another view of the Runbooks page (an open from the library, Back or
   * Forward): the link that was used went with it, so focus lands on the heading once it
   * shows, unless focus is already on a control. A first view moves nothing.
   */
  landOnHeading?: boolean;
  /**
   * Round 19 (SPEC §5): in-memory navigation requests from the route (never in the hash):
   * the view and the Trial sub-view to open, and a dialog to open once after load.
   */
  nav?: { view?: NavOpts['runbookView']; trialTab?: NavOpts['trialTab']; action?: NavOpts['runbookAction'] } | null;
  /** Called once a navigation request was applied, so the page drops the action from the route. */
  onNavApplied?: (view: EditorView) => void;
}

const DEMO_READ_ONLY = `Demo mode: ${DEMO_RUNBOOKS_TEXT}`;
const CONFLICT_TEXT = 'Someone else changed this draft. Reload it to see their changes.';
const SAVE_FIRST = 'Save or discard your changes to use these.';
const SET_ASIDE_TITLE = 'Their version is loaded. Your edits were not saved.';
const NO_CREATE = 'You cannot create runbooks. Ask an administrator for permission to manage runbooks.';
const READ_ONLY_NOTE_ID = 'runbook-read-only-note';
/** The line that says why the version cannot start a trial (Start trial's description). */
const TRIAL_REASON_ID = 'runbook-trial-reason';

/**
 * Where focus goes once a write settles (see the effect that fulfils it). 'more' is a write
 * started from the More actions menu or one of its dialogs: focus goes back to the menu's
 * trigger, where the menu itself returns it once it has closed, so it moves only once.
 */
type FocusAfter = 'issues' | 'conflict' | 'set-aside' | 'more' | 'settled';

/** A soft-disabled control: it keeps focus while a request runs (WCAG 2.4.3), and says so. */
function softDisabled(off: boolean, className?: string): { 'aria-disabled'?: true; className?: string } {
  return off
    ? { 'aria-disabled': true, className: cn('cursor-not-allowed opacity-50', className) }
    : { className };
}

/** The editor's page heading, focusable from code so a hand-over can land on it. */
function focusHeading(root: ParentNode | null): void {
  const h1 = root?.querySelector('h1');
  if (!h1) return;
  if (!h1.hasAttribute('tabindex')) h1.setAttribute('tabindex', '-1');
  (h1 as HTMLElement).focus();
}

/** True when keyboard focus fell to the page (its control went with the view it lived in). */
function focusDropped(): boolean {
  const active = document.activeElement;
  return !active || active === document.body || !active.isConnected;
}

/** The outline item of a step (or the details item), for focus after a removal or a sheet. */
function outlineItem(root: ParentNode | null, id: string): HTMLElement | null {
  if (!root) return null;
  return id === DETAILS_ID
    ? (root.querySelector('[data-outline-item="details"]') as HTMLElement | null)
    : (root.querySelector(`[data-outline-step="${CSS.escape(id)}"]`) as HTMLElement | null);
}

/** "A runbook with the id 'x' already exists. Choose another id." for a taken id. */
export function takenIdMessage(id: string): string {
  return `A runbook with the id '${id}' already exists. Choose another id.`;
}
const VALIDATE_DELAY_MS = 450;
const MATCH_DELAY_MS = 900;

/**
 * The version the editor shows: the draft, else the one in review, else the live one. A
 * retired runbook shows its retired version (the last published text, which Restore makes
 * live again), read only, whatever else it holds.
 */
export function workingVersion(detail: RunbookDetail | null): RunbookVersionDoc | null {
  if (!detail) return null;
  if (detail.summary.retired) return detail.retired ?? null;
  return detail.draft ?? detail.in_review ?? detail.live ?? null;
}

/** The newest retired version listed in a detail's history, or null. */
function newestRetired(detail: RunbookDetail): number | null {
  const retired = detail.versions.filter((v) => v.state === 'retired').map((v) => v.version);
  return retired.length ? Math.max(...retired) : null;
}

/**
 * A detail the editor can show. A retired runbook's detail carries its retired version; a
 * server that does not send it is asked for that version, so the page never falls back to
 * a load error for a runbook that is only retired.
 */
export async function withRetiredVersion(detail: RunbookDetail, signal?: AbortSignal): Promise<RunbookDetail> {
  if (!detail.summary.retired || detail.retired) return detail;
  const number = newestRetired(detail);
  if (number === null) return detail;
  const retired = await getRunbookVersion(detail.summary.id, number, signal);
  return { ...detail, retired };
}

/** The case values a preview fills, read from one case (its primary entity, rule and source). */
export function caseValuesFrom(c: Case): CaseValues {
  const out: CaseValues = {};
  const entity = c.entity;
  const map: Record<string, RunbookTemplateValue> = {
    ip: 'entity.ip',
    user: 'entity.user',
    host: 'entity.host',
    domain: 'entity.domain',
    file_hash: 'entity.hash',
  };
  if (entity?.value && map[entity.type]) out[map[entity.type]] = entity.value;
  const rule = c.rule_ids?.[0];
  if (rule) out['case.rule'] = rule;
  if (c.source_id) out['case.source_id'] = c.source_id;
  return out;
}

function seededDefinition(seedRule: string | null | undefined): RunbookDefinition {
  const defn = blankDefinition();
  if (seedRule) defn.applies_when = { ...defn.applies_when, rule_ids: [seedRule] };
  return defn;
}

function headerIssue(issue: PlacedIssue): boolean {
  return issue.stepId === null && !issue.field.startsWith('applies_when');
}

export function RunbookEditor({
  runbookId,
  initialDetail,
  initialEdits,
  seedRule,
  library,
  recentRules = [],
  onOpenRunbook,
  onBackToLibrary,
  landOnHeading = false,
  nav = null,
  onNavApplied,
}: RunbookEditorProps) {
  const isNew = runbookId === 'new';
  const username = useOptionalAuth()?.username ?? null;
  const canManage = useCan('runbooks', 'manage');
  const canPublish = useCan('runbooks', 'publish');
  const canCases = useCan('cases', 'read');
  const canSources = useCan('sources', 'read');
  const canCost = useCan('cost', 'view');
  const demo = useDemo().active;
  /** `?id=new` for a viewer who cannot create runbooks: a refusal, not an empty draft. */
  const refused = isNew && !canManage;
  const isPhone = useMediaQuery('(max-width: 767px)');
  const isWide = useMediaQuery('(min-width: 1680px)');
  const { announce, LiveRegion } = useLiveAnnouncer();
  const libraryLinkClick = useRouteLinkClick('#/runbooks');

  const [detail, setDetail] = React.useState<RunbookDetail | null>(initialDetail ?? null);
  const [loadState, setLoadState] = React.useState<'loading' | 'ready' | 'error' | 'notfound'>(
    isNew || initialDetail ? 'ready' : 'loading',
  );
  const [loadError, setLoadError] = React.useState<unknown>(null);
  const [reloadTick, setReloadTick] = React.useState(0);

  const version = workingVersion(detail);
  const baseline = React.useMemo<RunbookDefinition | null>(
    () => (isNew ? seededDefinition(seedRule) : version?.definition ?? null),
    // The seed only matters for a new runbook; a new detail resets the baseline.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [isNew, version],
  );
  // Edits carried over from a create open as unsaved changes (Markdown that does not read included).
  const carriedSource = initialEdits?.source ?? null;
  const [carriedParse] = React.useState(() => (carriedSource === null ? null : parseRunbookMarkdown(carriedSource)));
  const [working, setWorking] = React.useState<RunbookDefinition | null>(initialEdits?.definition ?? baseline);
  const [idEdited, setIdEdited] = React.useState(false);
  const [selected, setSelected] = React.useState<string>(DETAILS_ID);
  const [view, setView] = React.useState<EditorView>(carriedSource === null ? 'edit' : 'source');
  const [sourceText, setSourceText] = React.useState(carriedSource ?? '');
  const [sourceEdited, setSourceEdited] = React.useState(carriedSource !== null);
  const [sourceStale, setSourceStale] = React.useState(!!carriedParse && !carriedParse.definition);
  const [sourceIssues, setSourceIssues] = React.useState<RunbookIssue[]>(carriedParse?.issues ?? []);
  const [touched, setTouched] = React.useState<Set<string>>(() => new Set());
  const [attempted, setAttempted] = React.useState(false);
  const [validation, setValidation] = React.useState<{
    issues: RunbookIssue[];
    defn: RunbookDefinition | null;
    chars: number;
    budget: number;
    /** Round 21 (R21-RBS 8.7): worth checking, never blocking; absent from an older server. */
    warnings: RunbookIssue[];
  } | null>(null);
  const [match, setMatch] = React.useState<{
    state: MatchPanelState;
    preview: MatchPreview | null;
    error: string | null;
    code?: string | null;
  }>({
    state: canCases ? 'idle' : 'forbidden',
    preview: null,
    error: null,
  });
  const [matchTick, setMatchTick] = React.useState(0);
  // Round 21 (R21-RBS 8.7): the method the match preview uses. `null` previews with the method
  // in force, which the server names in its answer; that answer also tells the editor the
  // method in force for the header techniques hint.
  const [previewMethod, setPreviewMethod] = React.useState<RunbookSelectionMethod | null>(null);
  const [methodInForce, setMethodInForce] = React.useState<RunbookSelectionMethod | null>(null);
  const [matchOpen, setMatchOpen] = React.useState(false);
  const [historyOpen, setHistoryOpen] = React.useState(false);
  const [stepSheetOpen, setStepSheetOpen] = React.useState(false);
  const [busy, setBusy] = React.useState<string | null>(null);
  /**
   * A write refused because someone else changed the runbook first. `hadEdits` says whether
   * the person had unsaved edits when it came back, and `exported` is that version of theirs
   * as Markdown (null without edits). Only an edit is worth keeping: after a write made with
   * nothing unsaved (Publish, Send for review, Retire), the text on screen is just the stale
   * version the other person has since changed, and handing it back would invite pasting it
   * over their change.
   */
  const [conflict, setConflict] = React.useState<{
    latest: RunbookDetail | null;
    hadEdits: boolean;
    exported: string | null;
  } | null>(null);
  /**
   * The person's own version (Markdown), kept after they reloaded someone else's over it, so
   * they can take back what they still need. Shown until they dismiss it or leave the page.
   */
  const [setAside, setSetAside] = React.useState<string | null>(null);
  const [discardOpen, setDiscardOpen] = React.useState(false);
  const [rejectOpen, setRejectOpen] = React.useState(false);
  const [rejectReason, setRejectReason] = React.useState('');
  // Round 17: the trial dialogs (Start trial, Stop trial with or without editing after, Publish from a trial).
  const [startTrialOpen, setStartTrialOpen] = React.useState(false);
  // The Stop trial dialog's open state and its mode are kept apart: the mode outlives the
  // close, so the closing dialog keeps its title and its focus goes back to the button that
  // opened it (Radix returns focus after the open state has already changed).
  const [stopTrialOpen, setStopTrialOpen] = React.useState(false);
  const [stopTrialMode, setStopTrialMode] = React.useState<'stop' | 'edit'>('stop');
  const openStopTrial = (mode: 'stop' | 'edit') => {
    setStopTrialMode(mode);
    setStopTrialOpen(true);
  };
  const [publishTrialOpen, setPublishTrialOpen] = React.useState(false);
  // Round 19: Move back to trial, the Trial view's sub-view, the "Trial an edit" note and the
  // collapsed Applies when of the Trial and Performance views.
  const [moveBackOpen, setMoveBackOpen] = React.useState(false);
  const [trialTab, setTrialTab] = React.useState<TrialTab>((nav?.trialTab as TrialTab | undefined) ?? 'overview');
  const [trialEditNote, setTrialEditNote] = React.useState(false);
  const [conditionsOpen, setConditionsOpen] = React.useState(false);
  /** The server asked for a reason the cached reading did not (the reading changed since it was read). */
  const [publishReasonRequired, setPublishReasonRequired] = React.useState(false);
  const [pendingOpen, setPendingOpen] = React.useState<{
    id: string;
    detail?: RunbookDetail;
    edits?: RunbookCarriedEdits;
  } | null>(null);
  const [suggestions, setSuggestions] = React.useState<CriteriaSuggestions>({ rules: [], techniques: [], sources: [] });
  /** Ids a create was refused for (taken by another runbook), so the Id field says so. */
  const [refusedIds, setRefusedIds] = React.useState<ReadonlySet<string>>(() => new Set());
  /** Bumped to validate again at once (after a refused save, so the full list shows). */
  const [validateNonce, setValidateNonce] = React.useState(0);
  /** The view the person asked for while the Markdown does not read; a dialog asks first. */
  const [leaveSourceTo, setLeaveSourceTo] = React.useState<EditorView | null>(null);
  const pendingFocus = React.useRef<PlacedIssue | null>(null);
  const caseCache = React.useRef(new Map<string, CaseValues>());
  /**
   * The kind-specific fields each step set aside when its kind changed (see `switchStepKind`).
   * They belong to that step only: a step's entry goes when the step does (so a later step that
   * takes its id never inherits it), and every entry goes when the working copy is replaced.
   */
  const kindAside = React.useRef(new Map<string, KindFields>());
  /** What the person sees now, for a response that must tell what changed while it ran. */
  const live = React.useRef({ working, view, sourceEdited, sourceText, sourceStale, selected });
  React.useLayoutEffect(() => {
    live.current = { working, view, sourceEdited, sourceText, sourceStale, selected };
  });
  /**
   * The definition a write sent, keyed to the detail its response produced: the baseline
   * sync below replaces the working copy only when it still equals what was sent ('force'
   * when the person chose to replace it: Reload, Discard). A null detail means the next one
   * to arrive (a Reload that reads it again). It is state, not a ref, so the render that
   * uses it is pure: a render React throws away (StrictMode renders twice in development)
   * takes nothing with it, and the render React keeps sees the same marker (wrb-01).
   */
  const [pendingSync, setPendingSync] = React.useState<{
    detail: RunbookDetail | null;
    sent: RunbookDefinition | 'force';
  } | null>(null);
  const focusAfter = React.useRef<FocusAfter | null>(null);
  /** A field to focus when the phone step sheet opens (instead of its first control). */
  const sheetFocus = React.useRef<{ stepId: string | null; field: string } | null>(null);
  /** A step just added from the outline's menu, whose title takes focus once the menu closes. */
  const newStepFocus = React.useRef<string | null>(null);
  const rootRef = React.useRef<HTMLDivElement>(null);
  const historyButtonRef = React.useRef<HTMLButtonElement>(null);
  const matchButtonRef = React.useRef<HTMLButtonElement>(null);
  const moreTriggerRef = React.useRef<HTMLButtonElement>(null);
  const trialButtonRef = React.useRef<HTMLButtonElement>(null);
  const chooserRef = React.useRef<HTMLButtonElement>(null);
  /** The chooser the empty Trial view offers, a second "Trial a change" button. */
  const emptyChooserRef = React.useRef<HTMLButtonElement>(null);
  /**
   * The control Move back to trial was opened from, for focus on cancel: the chooser, the empty
   * Trial view's chooser or More; a library row's action ('nav') has no opener left on this
   * page, so focus goes to the header's "Trial a change" (else More).
   */
  const moveBackReturn = React.useRef<HTMLElement | null>(null);
  const openMoveBack = (from: 'chooser' | 'empty' | 'more' | 'nav') => {
    moveBackReturn.current =
      from === 'more'
        ? moreTriggerRef.current
        : from === 'empty'
          ? emptyChooserRef.current ?? chooserRef.current
          : chooserRef.current ?? moreTriggerRef.current;
    setMoveBackOpen(true);
  };
  /** Where focus returns when History closes: the History button, or the chooser that opened it. */
  const historyReturn = React.useRef<HTMLElement | null>(null);
  const openHistory = (from: 'button' | 'chooser' | 'empty') => {
    historyReturn.current =
      from === 'chooser'
        ? chooserRef.current ?? historyButtonRef.current
        : from === 'empty'
          ? emptyChooserRef.current ?? historyButtonRef.current
          : historyButtonRef.current;
    setHistoryOpen(true);
  };
  const stopEditRef = React.useRef<HTMLButtonElement>(null);
  const reloadButtonRef = React.useRef<HTMLButtonElement>(null);
  const copyMineRef = React.useRef<HTMLButtonElement>(null);
  const leaveSourceReturn = React.useRef<HTMLElement | null>(null);

  // ---- load --------------------------------------------------------------------------- //
  React.useEffect(() => {
    if (isNew || (initialDetail && reloadTick === 0)) return;
    const ctrl = new AbortController();
    setLoadState((s) => (s === 'ready' && detail ? s : 'loading'));
    getRunbookDetail(runbookId, ctrl.signal)
      .then((d) => withRetiredVersion(d, ctrl.signal))
      .then((d) => {
        if (ctrl.signal.aborted) return;
        setDetail(d);
        setLoadState('ready');
      })
      .catch((err) => {
        if (ctrl.signal.aborted) return;
        const failure = runbookFailure(err, 'Could not load this runbook.');
        if (failure.code === 'runbook_not_found' || failure.status === 404) setLoadState('notfound');
        else {
          setLoadError(err);
          setLoadState('error');
        }
      });
    return () => ctrl.abort();
    // `detail` is read only to keep the page while a reload runs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runbookId, isNew, reloadTick]);

  // A new detail (load, save, publish, reload) resets the working copy to its version, in
  // the same render, so the page never draws a frame without one. A write's response does so
  // only when the working copy still equals what that write sent: an edit typed while the
  // request ran is kept, and then reads as unsaved against the new baseline.
  const [syncedBaseline, setSyncedBaseline] = React.useState(baseline);
  if (baseline !== syncedBaseline) {
    const held = pendingSync;
    const pending = held && (held.detail === null || held.detail === detail) ? held.sent : null;
    if (held) setPendingSync(null);
    const reference = pending === 'force' ? null : pending ?? syncedBaseline;
    const keepLocal = pending !== 'force' && !!working && !!reference && !sameDefinition(working, reference);
    setSyncedBaseline(baseline);
    // The person chose to replace their working copy (Reload, Discard): nothing set aside stays.
    if (pending === 'force') kindAside.current.clear();
    if (!keepLocal) {
      setWorking(baseline);
      setSourceEdited(false);
      setSourceStale(false);
      setSourceIssues([]);
      if (baseline && selected !== DETAILS_ID && !baseline.steps.some((s) => s.id === selected)) {
        setSelected(baseline.steps[0]?.id ?? DETAILS_ID);
      }
    }
  }

  // First load of an existing runbook: open on its first step, or where carried edits were made.
  const openedOn = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (!baseline || openedOn.current === runbookId) return;
    openedOn.current = runbookId;
    const carriedAt = initialEdits?.selected;
    const carried =
      carriedAt && (carriedAt === DETAILS_ID || initialEdits.definition.steps.some((s) => s.id === carriedAt)) ? carriedAt : null;
    setSelected(carried ?? (isNew ? DETAILS_ID : baseline.steps[0]?.id ?? DETAILS_ID));
  }, [baseline, runbookId, isNew, initialEdits]);

  // A step that is gone takes what it set aside with it (see `kindAside`).
  React.useEffect(() => {
    if (!working) return;
    const ids = new Set(working.steps.map((s) => s.id));
    for (const id of Array.from(kindAside.current.keys())) if (!ids.has(id)) kindAside.current.delete(id);
  }, [working]);

  // Criteria suggestions: the rule catalogue, recent rules, techniques and sources (fail-soft).
  React.useEffect(() => {
    if (refused) return;
    let alive = true;
    const libRules = library.flatMap((r) => r.applies_to.rule_ids);
    const libTechniques = library.flatMap((r) => r.applies_to.mitre);
    const attempt = <T,>(read: () => Promise<T>): Promise<T> => {
      try {
        return read();
      } catch (err) {
        return Promise.reject(err);
      }
    };
    Promise.allSettled([attempt(() => api.rules.list()), attempt(() => api.listSources())]).then(([rules, sources]) => {
      if (!alive) return;
      const catalogue = rules.status === 'fulfilled' ? rules.value.detection ?? [] : [];
      const sourceList = sources.status === 'fulfilled' ? sources.value.sources ?? [] : [];
      const uniq = (xs: string[]) => Array.from(new Set(xs.filter(Boolean))).sort((a, b) => a.localeCompare(b));
      setSuggestions({
        rules: uniq([...catalogue.map((r) => r.name), ...recentRules, ...libRules]),
        techniques: uniq([...catalogue.flatMap((r) => r.mitre ?? []), ...libTechniques]),
        sources: [
          ...sourceList.map((s) => ({ value: s.id, label: s.display_name || s.id })),
          ...uniq(sourceList.map((s) => s.source_type)).map((t) => ({ value: `type:${t}`, label: `Any ${t} source` })),
        ],
      });
    });
    return () => {
      alive = false;
    };
    // Suggestions are read once per editor.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- derived ------------------------------------------------------------------------ //
  const summary = detail?.summary ?? null;
  const builtin = summary?.origin === 'builtin';
  const retired = !!summary?.retired;
  // Round 17: a running trial pins the version in review; it cannot change until the
  // trial stops (the server refuses a save or a discard: 409 runbook_trial_active).
  const activeTrial = detail?.trial && detail.trial.phase !== 'ended' ? detail.trial : null;
  const inTrial = !!activeTrial && !retired;
  const trialEligibility = detail?.trial_eligibility ?? null;
  const readOnlyReason: string | null = demo
    ? DEMO_READ_ONLY
    : builtin
      ? null
      : !canManage
        ? 'You can view this runbook but not change it.'
        : retired
          ? canPublish
            ? 'Retired runbooks are read only. Restore it to make it match new cases again.'
            : 'Retired runbooks are read only. Someone with permission to publish can restore it.'
          : inTrial
            ? canPublish
              ? `This version is in trial. Stop the trial to edit it.`
              : 'This version is in trial. Someone with permission to publish can stop the trial so it can be edited.'
            : null;
  const readOnly = demo || builtin || !canManage || retired || inTrial;
  // The Trial view's data: read for an operator runbook by a viewer who may read cases.
  const trialState = useTrialView(isNew ? null : runbookId, !isNew && !!detail && !builtin && canCases);
  // Row-level data scope hides the trial's figures from this viewer: the Trial view of a
  // running trial says so in one sentence instead of the figures.
  const trialScoped = trialState.status === 'scope';
  // Round 19: the Trial view is always listed for an operator runbook (an empty Trial view
  // says what a trial is and offers the same control as the header), and Performance for a
  // runbook with a version that was ever published (built-ins included).
  const hasTrialView = !isNew && !!detail && !builtin;
  const everPublished = !!detail && (builtin || detail.versions.some((v) => !!v.published_at));
  const hasPerformanceView = !isNew && everPublished;
  // The strip's paired count and reading come from the trial view when it is loaded: the
  // chip on the detail holds the reading as it was last read, which can lag behind.
  const stripDetail = React.useMemo<RunbookDetail | null>(() => {
    const view = trialState.view;
    if (!detail || !activeTrial || !view?.trial || view.trial.trial_id !== activeTrial.trial_id || !view.reading) return detail;
    return { ...detail, trial: { ...activeTrial, paired: view.reading.paired, reading: view.reading.reading } };
  }, [detail, activeTrial, trialState.view]);
  const trialReload = trialState.reload;
  // A write (start, stop, publish, send back, retire) changes the revision: read the trial again.
  const seenRevision = React.useRef<number | null>(null);
  React.useEffect(() => {
    const revision = detail?.revision ?? null;
    if (seenRevision.current !== null && revision !== null && revision !== seenRevision.current) trialReload();
    seenRevision.current = revision;
  }, [detail?.revision, trialReload]);
  // A view that went away (the Trial view of a built-in, Performance of a runbook never
  // published) falls back to Edit.
  React.useEffect(() => {
    if (!detail) return;
    if ((view === 'trial' && !hasTrialView) || (view === 'performance' && !hasPerformanceView)) setView('edit');
  }, [view, detail, hasTrialView, hasPerformanceView]);
  // Markdown that does not read is an unsaved change wherever the person is.
  const changed = !!working && !!baseline && (!sameDefinition(working, baseline) || (sourceEdited && sourceStale));
  // Once a create or a copy hands over to the new runbook's own page, nothing is left unsaved here.
  const dirty = changed && !pendingOpen;
  const hasDraft = !!detail?.draft;
  const inReview = !!detail?.in_review && !detail?.draft;
  const publishable = detail?.draft ?? detail?.in_review ?? null;
  /** The version number the Markdown names: the one being written, or the retired one shown. */
  const sourceVersion = retired ? version?.version ?? null : publishable?.version ?? null;
  // Round 19 (SPEC §5.1): the trial control the header shows and the line that says why it
  // cannot be used. Demo mode shows the control a publisher would see and opens what it
  // opens, with every submit held back.
  const affordance = trialAffordance({
    isNew,
    demo,
    canPublish,
    canManage,
    builtin,
    retired,
    hasLive: !!detail?.live && !retired,
    hasWorking: !!publishable,
    trialRunning: !!activeTrial,
    dirty,
    eligibility: trialEligibility,
  });
  const returnEligibility = detail?.return_to_trial ?? null;
  const hasEarlierVersion = !!detail?.versions.some((v) => v.state === 'superseded' && !!v.published_at);

  useUnsavedChanges(dirty && !readOnly);
  useNavigationBlocker(dirty && !readOnly, {
    title: 'Discard your changes to this runbook?',
    description: 'The edits since your last save are lost.',
    confirmLabel: 'Discard changes',
    cancelLabel: 'Keep editing',
    sameRoute: true,
  });

  React.useEffect(() => {
    // Runs after the blocker above let go (React runs every cleanup of a commit first).
    if (!pendingOpen) return;
    if (pendingOpen.edits) onOpenRunbook(pendingOpen.id, pendingOpen.detail, pendingOpen.edits);
    else onOpenRunbook(pendingOpen.id, pendingOpen.detail);
  }, [pendingOpen, onOpenRunbook]);

  // ---- validation (debounced) ----------------------------------------------------------- //
  const useSource = view === 'source' && sourceEdited;
  const shouldValidate = !demo && (!readOnly || (canPublish && !!publishable && !retired && !builtin));
  const validateKey = !shouldValidate
    ? null
    : useSource
      ? `${validateNonce}|s:${sourceText}`
      : working
        ? `${validateNonce}|d:${JSON.stringify(working)}`
        : null;
  React.useEffect(() => {
    if (!validateKey || !working) return;
    const ctrl = new AbortController();
    const snapshot = working;
    const body = useSource ? { source: sourceText } : { definition: working };
    const timer = window.setTimeout(() => {
      validateRunbook(body, ctrl.signal)
        .then((v) =>
          setValidation({
            issues: v.issues,
            defn: snapshot,
            chars: v.prompt_chars,
            budget: v.prompt_budget,
            warnings: Array.isArray(v.warnings) ? v.warnings : [],
          }),
        )
        .catch(() => {
          /* Validation is advisory while typing; a save still asks the server. */
        });
    }, VALIDATE_DELAY_MS);
    return () => {
      window.clearTimeout(timer);
      ctrl.abort();
    };
    // `validateKey` captures the inputs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [validateKey]);

  // ---- match preview (debounced on the matching inputs only) ---------------------------- //
  const matchKey =
    working && !refused
      ? JSON.stringify([working.id, working.applies_when, working.priority, working.mitre, previewMethod, matchTick])
      : null;
  React.useEffect(() => {
    if (!matchKey || !working) return;
    if (!canCases) {
      setMatch({ state: 'forbidden', preview: null, error: null });
      return;
    }
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => {
      setMatch((m) => ({ ...m, state: 'loading', error: null, code: null }));
      const asked = previewMethod;
      previewRunbookMatch({ definition: working, method: asked }, ctrl.signal)
        .then((preview) => {
          setMatch({ state: 'ready', preview, error: null });
          if (asked === null) setMethodInForce(asMethod(preview.method));
        })
        .catch((err) => {
          if (ctrl.signal.aborted) return;
          const failure = runbookFailure(err, 'Could not test this runbook against recent cases.');
          const hidden = isCaseFiguresHidden(failure);
          if (hidden) setMatch({ state: hidden, preview: null, error: null });
          else if (failure.code === 'runbook_invalid' || failure.status === 422) setMatch({ state: 'invalid', preview: null, error: null });
          else setMatch({ state: 'error', preview: null, error: failure.message, code: failure.code ?? null });
        });
    }, MATCH_DELAY_MS);
    return () => {
      window.clearTimeout(timer);
      ctrl.abort();
    };
    // `matchKey` captures the matching inputs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [matchKey, canCases]);

  // ---- issues ------------------------------------------------------------------------- //
  const takenIds = React.useMemo(() => [...library.map((r) => r.id), ...refusedIds], [library, refusedIds]);
  // A new runbook's id must be free: the library says so before a save, the server after one.
  const idTaken = isNew && !!working?.id && takenIds.includes(working.id);
  const placed = React.useMemo(() => {
    const found = validation ? currentIssues(placeIssues(validation.issues, validation.defn), validation.defn, working) : [];
    if (!idTaken || !working || found.some((i) => i.stepId === null && i.field === 'id')) return found;
    const taken: PlacedIssue = { path: 'id', code: 'exists', message: takenIdMessage(working.id), stepId: null, field: 'id' };
    return [taken, ...found];
  }, [validation, working, idTaken]);
  const shown = React.useMemo(
    () => visibleIssues(placed, { gated: isNew, attempted, touched }),
    [placed, isNew, attempted, touched],
  );
  const problemSteps = React.useMemo(() => {
    const set = stepsWithIssues(shown);
    if (shown.some(headerIssue)) set.add(DETAILS_ID);
    return set;
  }, [shown]);
  const issueCount = placed.length;
  // A new runbook's summary waits for a save attempt (its fields show their own problems
  // once left), so the list never appears under the pointer while the form is filled in.
  const summaryIssues = isNew && !attempted ? [] : shown;

  const touch = (stepId: string | null) => (field: string) =>
    setTouched((prev) => {
      const key = fieldKey(stepId, field);
      if (prev.has(key)) return prev;
      const next = new Set(prev);
      next.add(key);
      return next;
    });

  const goTo = (issue: PlacedIssue) => {
    pendingFocus.current = issue;
    setView('edit');
    const opensSheet = isPhone && (!!issue.stepId || headerIssue(issue));
    if (issue.stepId) setSelected(issue.stepId);
    else if (headerIssue(issue)) setSelected(DETAILS_ID);
    if (opensSheet) {
      // The sheet focuses the field as it opens (see its onOpenAutoFocus).
      sheetFocus.current = { stepId: issue.stepId, field: issue.field };
      pendingFocus.current = null;
      setStepSheetOpen(true);
      return;
    }
    // The field mounts on the next render.
    window.setTimeout(() => {
      const target = pendingFocus.current;
      pendingFocus.current = null;
      if (target) focusField(target.stepId, target.field);
    }, 0);
  };

  // Focus after a write settles: the problems after a refused save, Reload after a conflict,
  // and the heading when the control that was used is gone (Publish, Save once saved).
  React.useEffect(() => {
    const target = focusAfter.current;
    if (!target || busy !== null) return;
    focusAfter.current = null;
    if (target === 'issues') {
      const heading = document.getElementById(ISSUES_HEADING_ID);
      if (heading) {
        heading.focus();
        heading.scrollIntoView?.({ block: 'nearest' });
        return;
      }
    }
    if (target === 'conflict' && reloadButtonRef.current) {
      reloadButtonRef.current.focus();
      return;
    }
    if (target === 'set-aside' && copyMineRef.current) {
      copyMineRef.current.focus();
      return;
    }
    // A create or a copy hands over to the new runbook's page, which takes focus itself.
    if (pendingOpen) return;
    if (target === 'more') {
      // A dialog still holding focus stays with it: one left open by a refusal (Send back
      // with a problem to fix), or one closing, which gives focus to the trigger itself.
      const active = document.activeElement;
      if (active instanceof HTMLElement && active.isConnected && active.closest('[role="dialog"], [role="alertdialog"]')) return;
      // The menu may still be closing: its item is gone already, and the menu then gives
      // focus to its trigger. Going there now means one move, not a stop on the heading first.
      const trigger = moreTriggerRef.current;
      if (trigger?.isConnected) {
        if (document.activeElement !== trigger) trigger.focus();
        return;
      }
    }
    const active = document.activeElement;
    if (!active || active === document.body || !active.isConnected) focusHeading(rootRef.current);
  });

  // Land on the heading once, the first time the page shows one (B77): a create, a copy or
  // an import that handed a runbook to this page always does; an open from the library, Back
  // or Forward does when focus fell to the page. Loading shows no heading of its own yet. The
  // mount-time `landOnHeading` decides, as `initialDetail` does: the page that rendered this
  // editor forgets the switch once it has happened.
  const landing = React.useRef<'always' | 'if-dropped' | null>(initialDetail ? 'always' : landOnHeading ? 'if-dropped' : null);
  const headingShown = !(loadState === 'loading' || (!isNew && loadState === 'ready' && !detail));
  React.useEffect(() => {
    const mode = landing.current;
    if (!mode || !headingShown) return;
    landing.current = null;
    if (mode === 'always' || focusDropped()) focusHeading(rootRef.current ?? document.querySelector('[data-runbook-editor]'));
  }, [headingShown]);

  // ---- editing ------------------------------------------------------------------------ //
  const change = (next: RunbookDefinition) => {
    if (readOnly) return;
    let value = next;
    if (isNew && !idEdited && working && next.title !== working.title) {
      value = { ...next, id: runbookIdFromTitle(next.title, takenIds) };
    }
    setWorking(value);
    if (sourceEdited && view !== 'source') setSourceEdited(false);
  };

  const selectStep = (id: string) => {
    setSelected(id);
    if (isPhone) setStepSheetOpen(true);
  };

  const onAddStep = (kind: StepKind) => {
    if (!working) return;
    const current = working.steps.find((s) => s.id === selected);
    const phase: PhaseId = current?.phase ?? working.steps[working.steps.length - 1]?.phase ?? 'triage';
    const { defn, id } = addStep(working, phase, kind);
    change(defn);
    openNewStep(id);
    announce(`Step ${stepNumber(defn, id).toLocaleString()} added to ${PHASE_LABEL[phase]}.`);
  };

  const onAddPhase = (phase: PhaseId) => {
    if (!working) return;
    const { defn, id } = addPhase(working, phase);
    change(defn);
    openNewStep(id);
    announce(`${PHASE_LABEL[phase]} added with one step.`);
  };

  /**
   * Select a step just added and put focus in its title, ready to name it: on a phone as its
   * sheet opens, otherwise once the Add menu has closed (it holds focus until then).
   */
  const openNewStep = (id: string) => {
    setSelected(id);
    if (isPhone) {
      sheetFocus.current = { stepId: id, field: 'title' };
      setStepSheetOpen(true);
      return;
    }
    newStepFocus.current = id;
  };
  const focusNewStep = () => {
    const id = newStepFocus.current;
    newStepFocus.current = null;
    if (id) window.setTimeout(() => focusField(id, 'title'), 0);
  };

  const describePlace = (defn: RunbookDefinition, id: string) => {
    const step = defn.steps.find((s) => s.id === id);
    if (!step) return '';
    const inPhase = defn.steps.filter((s) => s.phase === step.phase);
    return `${PHASE_LABEL[step.phase]}, step ${(inPhase.indexOf(step) + 1).toLocaleString()}`;
  };

  const onMove = (id: string, direction: -1 | 1) => {
    if (!working) return;
    const next = moveStep(working, id, direction);
    if (next === working) return;
    change(next);
    const step = next.steps.find((s) => s.id === id);
    announce(`Moved ${step?.title || 'the step'} to ${describePlace(next, id)}.`);
  };

  const onDrop = (id: string, beforeId: string | null, phase: PhaseId) => {
    if (!working) return;
    const next = moveStepBefore(working, id, beforeId, phase);
    change(next);
    const step = next.steps.find((s) => s.id === id);
    announce(`Moved ${step?.title || 'the step'} to ${describePlace(next, id)}.`);
  };

  const onRemove = (id: string) => {
    if (!working) return;
    const before = working;
    const setAside = kindAside.current.get(id);
    const index = before.steps.findIndex((s) => s.id === id);
    const next = removeStep(before, id);
    change(next);
    const nextSelected = next.steps[Math.min(index, next.steps.length - 1)]?.id ?? DETAILS_ID;
    setSelected(nextSelected);
    setStepSheetOpen(false);
    // The toast is the one message (assistive technology hears it once); focus moves to the
    // step now selected, so a second Enter never removes another step.
    toast('Step removed.', {
      action: {
        label: 'Undo',
        onClick: () => {
          // The step comes back with what it had set aside.
          if (setAside) kindAside.current.set(id, setAside);
          setWorking(before);
        },
      },
    });
    window.setTimeout(() => outlineItem(rootRef.current, nextSelected)?.focus(), 0);
  };

  const showView = (next: EditorView) => {
    if (!working) return;
    if (next === 'source') {
      setSourceText(exportMarkdown(working, sourceVersion));
      setSourceEdited(false);
      setSourceStale(false);
      setSourceIssues([]);
    } else if (view === 'source' && sourceStale) {
      // Leaving Markdown that does not read: the outline keeps the last version that did.
      setSourceEdited(false);
      setSourceStale(false);
      setSourceIssues([]);
    }
    setView(next);
  };

  const switchView = (next: EditorView) => {
    if (next === view || !working) return;
    if (view === 'source' && sourceEdited && sourceStale) {
      leaveSourceReturn.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setLeaveSourceTo(next);
      return;
    }
    showView(next);
  };

  // Round 19 (SPEC §5): the view a runbook opens on (Trial while a trial runs and the viewer
  // may read cases, else Steps) and the in-memory navigation requests, applied once after the
  // first load. An action opens its dialog when it may (in Demo mode too, with the submit
  // held back), else focus goes to the line that says why; then the route drops it, so Back
  // never opens the dialog again.
  const navApplied = React.useRef(false);
  React.useEffect(() => {
    if (navApplied.current || isNew || !detail || !working || carriedSource !== null) return;
    navApplied.current = true;
    const wanted = nav?.view ?? null;
    let next: EditorView | null = null;
    if (wanted === 'trial' && hasTrialView) next = 'trial';
    else if (wanted === 'performance' && hasPerformanceView) next = 'performance';
    else if (wanted === 'edit' || wanted === 'preview' || wanted === 'source') next = wanted;
    else if (activeTrial && canCases && hasTrialView) next = 'trial';
    if (next && next !== view) showView(next);
    if (nav?.trialTab) setTrialTab(nav.trialTab as TrialTab);
    const action = nav?.action ?? null;
    if (!action) return;
    const reasonLine = () => window.setTimeout(() => document.getElementById(TRIAL_REASON_ID)?.focus(), 0);
    if (action === 'start-trial') {
      if (affordance.control === 'start' && affordance.ready && issueCount === 0) setStartTrialOpen(true);
      else reasonLine();
    } else if (action === 'return-to-trial') {
      if (affordance.control === 'change' && returnEligibility?.eligible) openMoveBack('nav');
      else reasonLine();
    } else if (action === 'stop-trial') {
      if (activeTrial && canPublish && !retired) openStopTrial('stop');
      else reasonLine();
    }
    onNavApplied?.(next ?? view);
    // Applied once per editor, when the runbook first shows.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detail, working]);

  /** "Trial an edit" (the chooser): the Edit view, the first step's title, and the note. */
  const trialAnEdit = () => {
    showView('edit');
    setTrialEditNote(true);
    const first = working?.steps[0]?.id ?? null;
    if (!first || readOnly) return;
    setSelected(first);
    if (isPhone) {
      sheetFocus.current = { stepId: first, field: 'title' };
      setStepSheetOpen(true);
      return;
    }
    // The menu returns focus to its trigger as it closes; the field takes it after.
    window.setTimeout(() => focusField(first, 'title'), 50);
  };

  const onSourceChange = (text: string) => {
    if (readOnly) return;
    setSourceText(text);
    setSourceEdited(true);
    const parsed = parseRunbookMarkdown(text);
    setSourceIssues(parsed.issues);
    if (parsed.definition) {
      setWorking(parsed.definition);
      setSourceStale(false);
    } else {
      setSourceStale(true);
    }
  };

  // ---- writes ------------------------------------------------------------------------- //
  /**
   * Show a detail a write returned. `sent` is the working copy that write sent (the closure's
   * `working` of the render that started it), or 'force' to replace the working copy whatever
   * it holds (Reload, Discard): see the baseline sync above.
   */
  const applyDetail = (next: RunbookDetail, message?: string, sent: RunbookDefinition | 'force' | null = working) => {
    if (sent) setPendingSync({ detail: next, sent });
    setDetail(next);
    setConflict(null);
    setAttempted(false);
    setTouched(new Set());
    // The toast's own live region says it: one announcement per outcome (wrb-06).
    if (message) toast.success(message);
  };

  const failed = (err: unknown, fallback: string): RunbookApiFailure => {
    const failure = runbookFailure(err, fallback);
    // A create naming a taken id is not a stale revision: say so on the Id field, keep the form.
    if (failure.code === 'runbook_conflict' && (isNew || failure.exists)) {
      const id = working?.id ?? '';
      if (id) setRefusedIds((prev) => new Set(prev).add(id));
      setAttempted(true);
      toast.error(failure.message);
      if (working) goTo({ path: 'id', code: 'exists', message: failure.message, stepId: null, field: 'id' });
      return failure;
    }
    if (failure.code === 'runbook_conflict') {
      // What the person sees now (fields stay editable while a write runs), not what the
      // render that started the write held.
      const now = live.current;
      const current = now.working ?? working;
      const inSource = now.view === 'source' && now.sourceEdited;
      const hadEdits =
        !!current && !!baseline && (!sameDefinition(current, baseline) || (inSource && now.sourceStale));
      const exported = !hadEdits || !current ? null : inSource ? now.sourceText : exportMarkdown(current, sourceVersion);
      setConflict({ latest: failure.latest, hadEdits, exported });
      // An edit stays in the Source view until the person reloads, so they can copy it; Markdown
      // they were typing there stays exactly as typed.
      if (hadEdits && exported !== null && !inSource) {
        setSourceText(exported);
        setSourceEdited(true);
        setSourceStale(false);
        setView('source');
      }
      focusAfter.current = 'conflict';
      announce(CONFLICT_TEXT, 'assertive');
      return failure;
    }
    if (failure.code === 'runbook_invalid' && failure.issues.length) {
      // The server stops at the first problems it meets; keep every problem the last check of
      // this same text found as well, and check again at once for the full list. The summary
      // takes focus and says the count, so no toast repeats the server's partial one.
      setValidation((v) => ({
        issues: mergeIssues(failure.issues, v && sameDefinition(v.defn, working) ? v.issues : []),
        defn: working,
        chars: v?.chars ?? 0,
        // The limit the server last said (validation, else the detail); 0 shows no meter.
        budget: v?.budget ?? detail?.prompt_budget ?? 0,
        // A refused save names problems only; what was worth checking stays until the next check.
        warnings: v?.warnings ?? [],
      }));
      setAttempted(true);
      setValidateNonce((n) => n + 1);
      focusAfter.current = 'issues';
      return failure;
    }
    toast.error(failure.message);
    return failure;
  };

  /** Run one write at a time; `settleTo` is where focus goes when it settles without a problem to show. */
  const run = async (label: string, action: () => Promise<void>, settleTo: FocusAfter = 'settled') => {
    if (busy) return;
    setBusy(label);
    try {
      await action();
    } finally {
      focusAfter.current = focusAfter.current ?? settleTo;
      setBusy(null);
    }
  };

  /**
   * What changed on this page since a create sent `sent`, carried to the created runbook
   * `id`, or null when nothing did. The working copy takes the created id (on a new runbook
   * the id follows the title until it is edited, and the created runbook keeps the id it got).
   */
  const editsSince = (
    sent: { definition: RunbookDefinition; source: string | null },
    id: string,
  ): RunbookCarriedEdits | null => {
    const now = live.current;
    if (!now.working) return null;
    const source = now.view === 'source' && now.sourceEdited && now.sourceText !== sent.source ? now.sourceText : null;
    if (source === null && sameDefinition(now.working, sent.definition)) return null;
    return { definition: { ...now.working, id }, source, selected: now.selected };
  };

  const save = () =>
    run('save', async () => {
      if (!working) return;
      setAttempted(true);
      try {
        if (isNew) {
          const sent = { definition: working, source: useSource ? sourceText : null };
          const created = await createRunbook(useSource ? { source: sourceText } : { definition: working });
          // Fields stay editable while the create runs: what was typed meanwhile goes with the
          // page to the new runbook's own address (the effect above), as unsaved changes there.
          const edits = editsSince(sent, created.summary.id);
          if (!edits) setWorking(workingVersion(created)?.definition ?? working);
          setPendingOpen({ id: created.summary.id, detail: created, edits: edits ?? undefined });
          const message = edits ? 'Draft saved. What you typed while it saved is kept as unsaved changes.' : 'Draft saved.';
          toast.success(message);
          return;
        }
        if (!detail) return;
        const body = useSource
          ? { source: sourceText, expected_revision: detail.revision }
          : { definition: working, expected_revision: detail.revision };
        const next = await saveRunbookDraft(runbookId, body);
        applyDetail(next, next.revision === detail.revision ? 'No changes to save.' : 'Draft saved.', working);
      } catch (err) {
        failed(err, 'Could not save the draft.');
      }
    });

  const sendForReview = () =>
    run('submit', async () => {
      if (!detail?.draft) return;
      try {
        const next = await submitRunbookForReview(runbookId, {
          version: detail.draft.version,
          expected_revision: detail.revision,
        });
        applyDetail(next, 'Sent for review. Someone with publish rights can now publish it.');
      } catch (err) {
        failed(err, 'Could not send the draft for review.');
      }
    });

  const publish = () =>
    run('publish', async () => {
      if (!detail || !publishable) return;
      try {
        const next = await publishRunbook(runbookId, {
          version: publishable.version,
          expected_revision: detail.revision,
          content_hash: publishable.content_hash,
        });
        applyDetail(next, `Published v${publishable.version.toLocaleString()}. New cases get this version.`);
      } catch (err) {
        failed(err, 'Could not publish this version.');
      }
    });

  // ---- trials (Round 17) ---------------------------------------------------------------- //
  /** Start a trial of the version in review (or of the draft, which the start sends for review). */
  const startTrial = async (settings: { target_pairs: number; min_days: number }): Promise<boolean> => {
    if (!detail || !publishable) return false;
    let started = false;
    await run('start-trial', async () => {
      try {
        const next = await startRunbookTrial(runbookId, {
          version: publishable.version,
          content_hash: publishable.content_hash,
          expected_revision: detail.revision,
          ...settings,
        });
        applyDetail(next, `Trial of v${publishable.version.toLocaleString()} started. It samples new matching cases from now on.`);
        started = true;
      } catch (err) {
        failed(err, 'Could not start the trial.');
      }
    });
    return started;
  };

  /** Stop the running trial; the version stays in review. `thenEdit` opens the Edit view after. */
  const stopTrial = async (reason: string, thenEdit: boolean): Promise<boolean> => {
    if (!detail || !activeTrial) return false;
    let stopped = false;
    await run(
      'stop-trial',
      async () => {
        try {
          const next = await stopRunbookTrial(runbookId, { reason, expected_revision: detail.revision });
          applyDetail(
            next,
            thenEdit ? 'Trial stopped. You can edit the version now.' : 'Trial stopped. The version is back in review.',
          );
          if (thenEdit) setView('edit');
          stopped = true;
        } catch (err) {
          failed(err, 'Could not stop the trial.');
        }
      },
      thenEdit ? 'settled' : 'more',
    );
    return stopped;
  };

  /** Publish the version in trial, with the reason the reading asks for. */
  const publishFromTrial = async (reason: string | null): Promise<boolean> => {
    if (!detail || !publishable) return false;
    let published = false;
    await run('publish', async () => {
      try {
        const next = await publishRunbook(runbookId, {
          version: publishable.version,
          expected_revision: detail.revision,
          content_hash: publishable.content_hash,
          trial_override_reason: reason,
        });
        applyDetail(next, `Published v${publishable.version.toLocaleString()}. The trial ended; new cases get this version.`);
        published = true;
      } catch (err) {
        if (runbookFailure(err).code === 'runbook_trial_reason_required') {
          // The reading changed since the view was read (a case was classified): the
          // dialog stays open and asks for the reason, and the view reads again.
          setPublishReasonRequired(true);
          trialReload();
          return;
        }
        failed(err, 'Could not publish this version.');
      }
    });
    return published;
  };

  /**
   * Move back to trial (Round 19, SPEC §5.4): the live version's text becomes the next version,
   * in trial. Resolves with the refusal for the dialog to show, or null once it moved. A
   * conflict, or an answer after the library write (it says `reverted`), reloads the runbook so
   * the page shows the state the message names.
   */
  const moveBackToTrial = async (request: MoveBackRequest): Promise<RunbookApiFailure | null> => {
    const live = detail?.live;
    if (!detail || !live) return null;
    let refusal: RunbookApiFailure | null = null;
    await run('return-to-trial', async () => {
      try {
        const next = await returnRunbookToTrial(runbookId, {
          expected_revision: detail.revision,
          version: live.version,
          content_hash: live.content_hash,
          ...request,
        });
        const copied = next.trial?.version ?? live.version + 1;
        const restored = request.meanwhile === 'previous' ? next.summary.live_version : null;
        applyDetail(next, `v${copied.toLocaleString()} is in trial. ${meanwhileSentence(restored)}`);
        setTrialTab('overview');
        setView('trial');
      } catch (err) {
        const failure = runbookFailure(err, 'Could not move this version back to trial.');
        if (failure.code === 'runbook_conflict') {
          refusal = { ...failure, message: 'Someone else changed this runbook. Reload it to see their changes.' };
          setReloadTick((t) => t + 1);
        } else {
          refusal = failure;
          if (failure.reverted !== null) setReloadTick((t) => t + 1);
        }
      }
    });
    return refusal;
  };

  const reject = () =>
    run('reject', async () => {
      if (!detail?.in_review) return;
      const reason = rejectReason.trim();
      if (!reason) return;
      try {
        const next = await rejectRunbook(runbookId, {
          version: detail.in_review.version,
          reason,
          expected_revision: detail.revision,
        });
        setRejectOpen(false);
        setRejectReason('');
        applyDetail(next, 'Sent back to draft with your reason.');
      } catch (err) {
        failed(err, 'Could not send it back.');
      }
    }, 'more');

  /**
   * A detail a write returned, with a retired runbook's version filled in. The write itself
   * succeeded: when only that extra read fails, the detail is shown as it came (the page then
   * offers Retry, which reads it again) rather than reporting the write as failed.
   */
  const showable = async (next: RunbookDetail): Promise<RunbookDetail> => {
    try {
      return await withRetiredVersion(next);
    } catch {
      return next;
    }
  };

  const simple = (
    label: string,
    call: () => Promise<RunbookDetail>,
    message: string,
    fallback: string,
    settleTo: FocusAfter = 'settled',
  ) =>
    run(
      label,
      async () => {
        try {
          // A retire answers with a retired runbook: show its retired version in the same step.
          applyDetail(await showable(await call()), message);
        } catch (err) {
          failed(err, fallback);
        }
      },
      settleTo,
    );

  // Retire and Mark reviewed are More actions; Restore is a header button.
  const retire = () =>
    simple('retire', () => retireRunbook(runbookId, { expected_revision: detail?.revision }), 'Retired. It no longer matches new cases.', 'Could not retire this runbook.', 'more');
  const restore = () =>
    simple('restore', () => restoreRunbook(runbookId, { expected_revision: detail?.revision }), 'Restored. It matches new cases again.', 'Could not restore this runbook.');
  const markReviewed = () =>
    simple('reviewed', () => markRunbookReviewed(runbookId, { expected_revision: detail?.revision }), 'Marked as reviewed.', 'Could not mark it as reviewed.', 'more');

  const duplicate = (settleTo: FocusAfter = 'settled') =>
    run(
      'duplicate',
      async () => {
        try {
          const copy = await duplicateRunbook(runbookId, { expected_revision: detail?.revision });
          toast.success('Copied. Your copy starts as a draft.');
          setPendingOpen({ id: copy.summary.id, detail: copy });
        } catch (err) {
          failed(err, 'Could not copy this runbook.');
        }
      },
      settleTo,
    );

  const discard = () =>
    run('discard', async () => {
      try {
        // Bound to the revision on screen: a draft someone else changed since is never
        // discarded unseen (409 runbook_conflict shows their version instead).
        const result = await discardRunbookDraft(runbookId, detail?.revision);
        setDiscardOpen(false);
        if (result.removed || !result.detail) {
          toast.success('Draft discarded.');
          setWorking(baseline);
          onBackToLibrary();
          return;
        }
        applyDetail(await showable(result.detail), 'Draft discarded.', 'force');
      } catch (err) {
        setDiscardOpen(false);
        failed(err, 'Could not discard the draft.');
      }
    }, 'more');

  const restoreVersion = async (n: number) => {
    if (changed) return;
    try {
      // A retired runbook stays retired: its page keeps showing the retired version, and the
      // new draft waits beside it (the governance strip names it).
      const next = await showable(
        await restoreRunbookVersionAsDraft(runbookId, n, { expected_revision: detail?.revision }),
      );
      setHistoryOpen(false);
      applyDetail(
        next,
        next.summary.retired
          ? `Version ${n.toLocaleString()} restored as a draft. It waits while the runbook is retired.`
          : `Version ${n.toLocaleString()} restored as a draft.`,
      );
    } catch (err) {
      failed(err, 'Could not restore that version.');
    }
  };

  const exportMd = () =>
    run(
      'export',
      async () => {
        try {
          const file = await exportRunbookMarkdown(runbookId);
          if (!downloadBlob(`${runbookId}.md`, file.blob)) toast.error('This browser could not start the download.');
        } catch (err) {
          toast.error(runbookFailure(err, 'Could not export this runbook.').message);
        }
      },
      'more',
    );

  /**
   * Reload after a conflict: the other person's version replaces the working copy and the
   * revision, so the next save is made on top of their change, never over it unseen. The
   * person's own version stays on the page as a labelled copy (Markdown) to take back what
   * they still need, unless it is the same runbook as theirs. A copy is kept only of an edit:
   * one they had when the write was refused, or one made since. Without one there is nothing
   * of theirs to keep, and the stale text on screen is not offered back.
   */
  const reload = () => {
    const latest = conflict?.latest;
    const edited = !!conflict?.hadEdits || changed;
    const mine = !edited ? null : sourceEdited ? sourceText : working ? exportMarkdown(working, sourceVersion) : null;
    const theirs = latest ? workingVersion(latest) : null;
    const same = !!theirs && !!working && sameDefinition(theirs.definition, working) && !(sourceEdited && sourceStale);
    setConflict(null);
    setView('edit');
    setSourceEdited(false);
    setSourceStale(false);
    setSourceIssues([]);
    if (mine !== null && !same) {
      setSetAside(mine);
      focusAfter.current = 'set-aside';
      announce(SET_ASIDE_TITLE);
    } else {
      setSetAside(null);
      // Reload is gone with the conflict: focus lands on the heading, not the page body.
      focusAfter.current = 'settled';
    }
    if (latest && theirs) applyDetail(latest, undefined, 'force');
    else {
      // The read that follows replaces the working copy: the person chose to reload.
      setPendingSync({ detail: null, sent: 'force' });
      setReloadTick((t) => t + 1);
    }
  };

  const copyMine = async () => {
    if (setAside === null) return;
    if (await copyText(setAside)) toast.success('Copied your version.');
    else toast.error('This browser could not copy. Select the text under Show your version instead.');
  };

  const dismissSetAside = () => {
    setSetAside(null);
    window.setTimeout(() => focusHeading(rootRef.current), 0);
  };

  const loadCaseValues = async (caseId: string): Promise<CaseValues> => {
    const hit = caseCache.current.get(caseId);
    if (hit) return hit;
    const values = caseValuesFrom(await api.getCase(caseId));
    caseCache.current.set(caseId, values);
    return values;
  };

  // ---- render ------------------------------------------------------------------------- //
  if (refused) {
    return (
      <div className="space-y-4" data-runbook-editor="refused">
        <PageHeader title="New runbook" back={{ label: 'All runbooks', href: '#/runbooks' }} />
        <Unauthorized message={NO_CREATE} />
      </div>
    );
  }
  if (loadState === 'loading' || (!isNew && loadState === 'ready' && !detail)) {
    return (
      <div className="space-y-4" aria-busy="true" data-runbook-editor="loading">
        <PageHeader title="Runbook" back={{ label: 'All runbooks', href: '#/runbooks' }} />
        {/* Round 21 (UIL L2, UIL-D20): a static frame holding the page's one ring. */}
        <div className="surface-panel h-64">
          <RegionLoadingState page="runbooks" primary layout="panel" label="Loading the editor" />
        </div>
      </div>
    );
  }
  if (loadState === 'notfound') {
    return (
      <div className="space-y-4" data-runbook-editor="notfound">
        <PageHeader title="Runbook not found" back={{ label: 'All runbooks', href: '#/runbooks' }} />
        <EmptyState
          title="This runbook does not exist."
          description="It may have been a draft that was discarded."
          action={
            <Button asChild variant="outline">
              <a href="#/runbooks" onClick={libraryLinkClick}>
                All runbooks
              </a>
            </Button>
          }
        />
      </div>
    );
  }
  if (loadState === 'error' || !working) {
    return (
      <div className="space-y-4" data-runbook-editor="error">
        <PageHeader title="Runbook" back={{ label: 'All runbooks', href: '#/runbooks' }} />
        <LoadError
          title="Could not load this runbook"
          error={loadError}
          onRetry={() => setReloadTick((t) => t + 1)}
          fallback="The runbook could not be read right now."
        />
      </div>
    );
  }

  const title = isNew ? 'New runbook' : summary?.title || working.title || runbookId;
  const libraryTitles = new Map(library.map((r) => [r.id, r.title] as const));
  const trialRefreshKey = trialState.view ? Date.parse(trialState.view.generated_at) || 0 : 0;
  const selectedStep = working.steps.find((s) => s.id === selected) ?? null;
  const stepIssues = selectedStep ? shown.filter((i) => i.stepId === selectedStep.id) : [];
  const headerIssues = shown.filter(headerIssue);
  const appliesIssues = shown.filter((i) => i.stepId === null && i.field.startsWith('applies_when')).map((i) => i.message);
  const previewCases = match.preview
    ? [...match.preview.gets_it, ...match.preview.another_wins, ...match.preview.near_misses]
    : [];
  const testCases = previewCases.map((c) => ({ case_id: c.case_id, case_number: c.case_number, title: c.title }));
  const canTest = canManage && canSources && canCases && !demo && !readOnly;
  // The investigator guidance limit is the server's (a setting, Round 17), never a constant: a
  // stored version is measured against the detail's `prompt_budget`, an edit against the
  // validation's. An older server that sends none shows no meter.
  const serverBudget = detail?.prompt_budget ?? 0;
  const guidance = !shouldValidate
    ? version && serverBudget > 0
      ? { chars: version.prompt_chars, budget: serverBudget }
      : null
    : validation && validation.budget > 0
      ? { chars: validation.chars, budget: validation.budget }
      : null;
  const savedStamp = dirty
    ? 'Unsaved changes'
    : hasDraft && !retired && summary?.updated_at && !Number.isNaN(Date.parse(summary.updated_at))
      ? `Draft saved ${humanizeAge(summary.updated_at)}`
      : null;
  const publishBlocked = issueCount > 0;

  const writeBusy = busy !== null;
  const readOnlyNoteId = readOnlyReason ? READ_ONLY_NOTE_ID : undefined;

  const primaryActions: React.ReactNode[] = [];
  if (!readOnly) {
    if (isNew || dirty || (!hasDraft && !inReview)) {
      primaryActions.push(
        <Button
          key="save"
          type="button"
          onClick={() => void save()}
          disabled={!isNew && !dirty}
          aria-busy={busy === 'save' || undefined}
          variant={dirty || isNew ? 'default' : 'outline'}
          {...softDisabled(writeBusy)}
        >
          Save draft
        </Button>,
      );
    }
    if (hasDraft && !dirty) {
      primaryActions.push(
        <Button
          key="submit"
          type="button"
          variant={canPublish ? 'outline' : 'default'}
          onClick={() => void sendForReview()}
          aria-busy={busy === 'submit' || undefined}
          {...softDisabled(writeBusy)}
        >
          <Send aria-hidden />
          Send for review
        </Button>,
      );
    }
  } else if (demo && canManage && !builtin && !retired) {
    // Demo Mode shows the write action it holds back, with the reason (§3.5).
    primaryActions.push(
      <Button
        key="save-demo"
        type="button"
        variant="outline"
        aria-describedby={readOnlyNoteId}
        onClick={() => undefined}
        {...softDisabled(true)}
      >
        Save draft
      </Button>,
    );
  }
  // Round 19 (SPEC §5.1): the trial control a publisher always sees, enabled or with its reason.
  const trialReady = affordance.control === 'start' && affordance.ready && !publishBlocked;
  const trialReasonFor = (): string | undefined => {
    if (trialReady) return undefined;
    if (affordance.reason) return TRIAL_REASON_ID;
    return demo ? READ_ONLY_NOTE_ID : undefined;
  };
  if (activeTrial && canPublish && !builtin && !retired && publishable && !dirty) {
    // In trial: Publish is the decision this page exists for (Stop trial is in More). Demo
    // mode shows it held back with the reason.
    primaryActions.push(
      demo ? (
        <Button key="publish-demo" type="button" aria-describedby={readOnlyNoteId} onClick={() => undefined} {...softDisabled(true)}>
          {`Publish v${publishable.version.toLocaleString()}`}
        </Button>
      ) : (
        <Button
          key="publish"
          ref={trialButtonRef}
          type="button"
          onClick={() => setPublishTrialOpen(true)}
          disabled={publishBlocked}
          aria-busy={busy === 'publish' || undefined}
          data-publish="trial"
          {...softDisabled(writeBusy && !publishBlocked)}
        >
          {publishBlocked ? problemsLabel(issueCount) : `Publish v${publishable.version.toLocaleString()}`}
        </Button>
      ),
    );
  } else {
    if (affordance.control === 'start') {
      // Start trial leads when the version can start one (in Demo mode it opens the dialog
      // with the submit held back); one that cannot says why before the click.
      primaryActions.push(
        <Button
          key="start-trial"
          ref={trialButtonRef}
          type="button"
          variant={trialReady ? 'default' : 'outline'}
          onClick={() => {
            if (trialReady && !writeBusy) setStartTrialOpen(true);
          }}
          aria-busy={busy === 'start-trial' || undefined}
          aria-describedby={trialReasonFor()}
          data-start-trial-action={
            trialEligibility?.eligible && !builtin && !retired && !dirty
              ? 'eligible'
              : builtin
                ? 'builtin'
                : retired
                  ? 'retired'
                  : dirty
                    ? 'unsaved'
                    : trialEligibility?.reason ?? 'ineligible'
          }
          {...softDisabled(writeBusy || !trialReady)}
        >
          <FlaskConical aria-hidden />
          Start trial
        </Button>,
      );
    } else if (affordance.control === 'change' && detail?.live) {
      primaryActions.push(
        <TrialChooser
          key="trial-change"
          triggerRef={chooserRef}
          liveVersion={detail.live.version}
          canEdit={canManage}
          moveBack={{ eligible: !!returnEligibility?.eligible, message: returnEligibility?.message || 'Move back to trial is not available for this runbook.' }}
          hasEarlier={hasEarlierVersion}
          onTrialEdit={trialAnEdit}
          onMoveBack={() => openMoveBack('chooser')}
          onEarlier={() => openHistory('chooser')}
        />,
      );
    }
    if (canPublish && !demo && !builtin && !retired && publishable && !dirty) {
      primaryActions.push(
        <Button
          key="publish"
          type="button"
          variant={trialReady ? 'outline' : 'default'}
          onClick={() => void publish()}
          disabled={publishBlocked}
          aria-busy={busy === 'publish' || undefined}
          data-publish=""
          {...softDisabled(writeBusy && !publishBlocked)}
        >
          {publishBlocked ? problemsLabel(issueCount) : 'Publish'}
        </Button>,
      );
    }
  }
  if (builtin && canManage) {
    primaryActions.push(
      <Button
        key="duplicate"
        type="button"
        onClick={() => {
          if (!demo) void duplicate();
        }}
        aria-busy={busy === 'duplicate' || undefined}
        aria-describedby={demo ? readOnlyNoteId : undefined}
        {...softDisabled(writeBusy || demo)}
      >
        <Copy aria-hidden />
        Duplicate to customise
      </Button>,
    );
  }
  if (retired && canPublish && !demo) {
    primaryActions.push(
      <Button key="restore" type="button" onClick={() => void restore()} aria-busy={busy === 'restore' || undefined} {...softDisabled(writeBusy)}>
        <RotateCcw aria-hidden />
        Restore
      </Button>,
    );
  }

  const moreItems: React.ReactNode[] = [];
  // Actions that would replace unsaved edits wait until they are saved or discarded.
  let heldBack = false;
  if (!isNew && detail) {
    if (hasDraft && canManage && !demo) {
      moreItems.push(
        <DropdownMenuItem key="discard" onSelect={() => setDiscardOpen(true)} className="text-critical-text focus:text-critical-text">
          <Trash2 aria-hidden />
          Discard draft
        </DropdownMenuItem>,
      );
    }
    if (activeTrial && canPublish && !retired) {
      // In Demo mode the dialog opens with its submit held back (SPEC §5.1).
      moreItems.push(
        <DropdownMenuItem key="stop-trial" onSelect={() => openStopTrial('stop')}>
          <Square aria-hidden />
          Stop trial
        </DropdownMenuItem>,
      );
    }
    if (affordance.control === 'change' && detail.live) {
      // Round 19: Move back to trial, also from More, disabled with its reason when it cannot run.
      const eligible = !!returnEligibility?.eligible;
      moreItems.push(
        <DropdownMenuItem
          key="return-to-trial"
          disabled={!eligible}
          onSelect={() => openMoveBack('more')}
          className="flex-col items-start gap-0.5 data-[disabled]:opacity-100"
          data-more-return-to-trial=""
        >
          <span className={eligible ? 'text-foreground' : 'text-muted-foreground'}>Move back to trial</span>
          {!eligible && returnEligibility?.message ? (
            <span className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{returnEligibility.message}</span>
          ) : null}
        </DropdownMenuItem>,
      );
    }
    if (detail.in_review && canPublish && !demo) {
      heldBack ||= changed;
      moreItems.push(
        <DropdownMenuItem key="reject" disabled={changed} onSelect={() => setRejectOpen(true)}>
          Send back to draft
        </DropdownMenuItem>,
      );
    }
    if (!builtin && canManage && !demo) {
      heldBack ||= changed;
      moreItems.push(
        <DropdownMenuItem key="duplicate" disabled={changed} onSelect={() => void duplicate('more')}>
          <Copy aria-hidden />
          Duplicate
        </DropdownMenuItem>,
      );
    }
    if (detail.live && !retired && !builtin && canPublish && !demo) {
      heldBack ||= changed;
      moreItems.push(
        <DropdownMenuItem key="reviewed" disabled={changed} onSelect={() => void markReviewed()}>
          Mark reviewed
        </DropdownMenuItem>,
      );
    }
    if (detail.live && !retired && !builtin && canManage && !demo) {
      heldBack ||= changed;
      // Retiring ends a running trial, which only a publisher may do (the server agrees: 403).
      const trialBlocks = !!activeTrial && !canPublish;
      moreItems.push(
        <DropdownMenuItem key="retire" disabled={changed || trialBlocks} onSelect={() => void retire()}>
          {trialBlocks ? 'Retire (needs publish rights while a trial runs)' : 'Retire'}
        </DropdownMenuItem>,
      );
    } else if (!detail.live && !retired && !builtin && canManage && !demo && everPublished) {
      // Round 19: a version moved back to trial with no version meanwhile leaves nothing live.
      moreItems.push(
        <DropdownMenuItem
          key="retire"
          disabled
          className="flex-col items-start gap-0.5 data-[disabled]:opacity-100"
          data-retire-none-live=""
        >
          <span className="text-muted-foreground">Retire</span>
          <span className="text-xs text-muted-foreground">{RETIRE_NONE_LIVE_TEXT}</span>
        </DropdownMenuItem>,
      );
    }
    if (moreItems.length) moreItems.push(<DropdownMenuSeparator key="sep" />);
    moreItems.push(
      <DropdownMenuItem key="export" onSelect={() => void exportMd()}>
        <Download aria-hidden />
        Export as Markdown
      </DropdownMenuItem>,
    );
  }

  // Round 19 (SPEC §5.2): the empty Trial view offers the header's control, or says why not.
  const emptyTrialAction: React.ReactNode =
    affordance.control === 'start' ? (
      trialReady ? (
        <Button type="button" onClick={() => setStartTrialOpen(true)} data-empty-start-trial="">
          <FlaskConical aria-hidden />
          Start trial
        </Button>
      ) : affordance.reason ? (
        <p className="text-sm text-muted-foreground">{affordance.reason.text}</p>
      ) : null
    ) : affordance.control === 'change' && detail?.live ? (
      <TrialChooser
        triggerRef={emptyChooserRef}
        liveVersion={detail.live.version}
        canEdit={canManage}
        moveBack={{ eligible: !!returnEligibility?.eligible, message: returnEligibility?.message || 'Move back to trial is not available for this runbook.' }}
        hasEarlier={hasEarlierVersion}
        onTrialEdit={trialAnEdit}
        onMoveBack={() => openMoveBack('empty')}
        onEarlier={() => openHistory('empty')}
      />
    ) : affordance.reason ? (
      <p className="text-sm text-muted-foreground">{affordance.reason.text}</p>
    ) : null;
  // Step titles of the version in trial, for the step use and lookup breakdowns.
  const stepTitles = new Map((version?.definition.steps ?? []).map((st) => [st.id, st.title] as const));

  const actions = (
    <div className="flex flex-wrap items-center justify-end gap-2" data-editor-actions="">
      {!isNew && detail ? (
        <Button ref={historyButtonRef} type="button" variant="ghost" onClick={() => openHistory('button')}>
          <HistoryIcon aria-hidden />
          History
        </Button>
      ) : null}
      {moreItems.length ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button ref={moreTriggerRef} type="button" variant="outline" size="icon" aria-label="More actions">
              <MoreHorizontal aria-hidden />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-60">
            {heldBack ? (
              <DropdownMenuLabel className="text-xs font-normal text-muted-foreground" data-held-back="">
                {SAVE_FIRST}
              </DropdownMenuLabel>
            ) : null}
            {moreItems}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
      {primaryActions}
    </div>
  );

  const matchProps = {
    state: match.state,
    preview: match.preview,
    error: match.error,
    errorCode: match.code ?? null,
    onRetry: () => setMatchTick((t) => t + 1),
    method: previewMethod ?? methodInForce ?? asMethod(match.preview?.method),
    onMethodChange: (m: RunbookSelectionMethod) => setPreviewMethod(m),
  };

  const stepPane =
    selected === DETAILS_ID || !selectedStep ? (
      <DetailsForm
        defn={working}
        readOnly={readOnly}
        isNew={isNew}
        issues={headerIssues}
        onChange={change}
        onTouch={touch(null)}
        onIdEdited={() => setIdEdited(true)}
        selectionMethod={methodInForce}
      />
    ) : (
      <StepForm
        defn={working}
        step={selectedStep}
        number={stepNumber(working, selectedStep.id)}
        readOnly={readOnly}
        issues={stepIssues}
        onChange={change}
        onTouch={touch(selectedStep.id)}
        onRemove={readOnly ? undefined : () => onRemove(selectedStep.id)}
        canTest={canTest}
        testCases={testCases}
        kindAside={kindAside}
      />
    );

  const mainPane =
    view === 'preview' ? (
      <AnalystPreview
        defn={working}
        cases={match.preview?.gets_it.length ? match.preview.gets_it : previewCases}
        loadCaseValues={canCases ? loadCaseValues : undefined}
        guidance={guidance}
        announce={announce}
      />
    ) : view === 'source' ? (
      <SourceView
        value={sourceText}
        onChange={readOnly ? undefined : onSourceChange}
        readOnly={readOnly}
        issues={useSource ? sourceIssues : []}
        stale={sourceStale}
      />
    ) : isPhone ? null : (
      stepPane
    );

  const returnTo = (ref: React.RefObject<HTMLElement | null>) => (event: Event) => {
    const target = ref.current;
    if (!target || !target.isConnected) return;
    event.preventDefault();
    target.focus();
  };

  // The conflict callout says what happens to the person's work: an edit they had stays in the
  // Source view, one made since is kept as a copy, and with none nothing of theirs is at stake.
  const conflictBody = !conflict
    ? null
    : conflict.hadEdits
      ? 'Reload it to see their changes. Your edit stays in the Source view until you reload, then as a copy to take back what you still need.'
      : changed
        ? 'Reload it to see their changes. What you changed since is kept as a copy to take back what you still need.'
        : 'Reload it to see their changes. You had no unsaved edits, so nothing of yours is lost.';

  // The live region comes after the editor's column, outside it: as the column's first child
  // (or a sibling before it in the page's own rhythm) it would push the page header down by
  // one gap, so the header would jump when the editor finishes loading.
  return (
    <>
      <div ref={rootRef} className="space-y-4" data-runbook-editor={readOnly ? 'read-only' : 'edit'}>
        <PageHeader title={title} back={{ label: 'All runbooks', href: '#/runbooks' }} actions={actions} />
        {summary?.summary && !isNew ? <p className="-mt-2 text-sm text-muted-foreground [overflow-wrap:anywhere]">{summary.summary}</p> : null}

        {/* Each outcome is spoken once, through the page announcer, while focus moves to the
            callout's action; the callouts are notes, not live regions that would say it again
            and read their buttons and Markdown with it. */}
        {conflict ? (
          <Callout
            intent="warning"
            role="note"
            title="Someone else changed this draft."
            data-conflict=""
            action={
              <Button ref={reloadButtonRef} type="button" variant="outline" size="sm" onClick={reload}>
                Reload
              </Button>
            }
          >
            {conflictBody}
          </Callout>
        ) : null}

        {setAside !== null && !conflict ? (
          <Callout
            intent="warning"
            role="note"
            title={SET_ASIDE_TITLE}
            data-set-aside=""
            action={
              <div className="flex flex-wrap items-center gap-2">
                <Button ref={copyMineRef} type="button" variant="outline" size="sm" onClick={() => void copyMine()}>
                  <Copy aria-hidden />
                  Copy your version
                </Button>
                <Button type="button" variant="ghost" size="sm" onClick={dismissSetAside}>
                  Dismiss
                </Button>
              </div>
            }
          >
            <p>Your version stays here until you leave this page, so you can take back what you still need and save again.</p>
            <details className="mt-2">
              <summary className="cursor-pointer rounded-sm text-sm font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                Show your version
              </summary>
              <Textarea
                readOnly
                aria-label="Your version, not saved"
                value={setAside}
                rows={10}
                spellCheck={false}
                className="mt-2 font-mono text-xs"
              />
            </details>
          </Callout>
        ) : null}

        <GovernanceStrip
          detail={stripDetail}
          username={username}
          isNew={isNew}
          dirty={dirty}
          canDuplicate={builtin && canManage && !demo}
          onOpenTrial={hasTrialView ? () => showView('trial') : undefined}
        />

        {readOnlyReason ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            {demo ? (
              <div id={READ_ONLY_NOTE_ID}>
                <DemoNotice>{DEMO_RUNBOOKS_TEXT}</DemoNotice>
              </div>
            ) : (
              <ReadOnlyNote id={READ_ONLY_NOTE_ID}>{readOnlyReason}</ReadOnlyNote>
            )}
            {inTrial && canPublish && !demo ? (
              <Button
                ref={stopEditRef}
                type="button"
                variant="outline"
                size="sm"
                onClick={() => openStopTrial('edit')}
                data-stop-trial-edit=""
              >
                Stop trial and edit
              </Button>
            ) : null}
          </div>
        ) : null}

        {/* Round 17 (E3) and Round 19 (SPEC §5.1): why the trial control cannot be used, said
            before the click; focusable, so a library action that cannot run lands here. */}
        {affordance.reason ? (
          <p
            id={TRIAL_REASON_ID}
            tabIndex={-1}
            className="flex items-start gap-1.5 text-sm text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            data-trial-reason={
              affordance.reason.kind === 'muted' ? 'publisher' : builtin ? 'builtin' : retired ? 'retired' : dirty ? 'unsaved' : trialEligibility?.reason ?? ''
            }
          >
            <FlaskConical className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            <span>
              {affordance.reason.text}
              {affordance.reason.kind === 'reason' && affordance.reason.duplicate && !demo ? (
                <>
                  {' '}
                  <button
                    type="button"
                    className="rounded-sm font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    onClick={() => void duplicate()}
                    data-duplicate-link=""
                  >
                    Duplicate to customise
                  </button>
                </>
              ) : null}
            </span>
          </p>
        ) : null}
        {trialEditNote && view === 'edit' && !publishable && !activeTrial ? (
          demo ? (
            // Demo mode saves nothing, so the note says why no trial starts from an edit.
            <div role="note" data-trial-edit-note="demo">
              <DemoNotice>{DEMO_TRIAL_EDIT_TEXT}</DemoNotice>
            </div>
          ) : (
            <p className="flex items-start gap-1.5 text-sm text-foreground" role="note" data-trial-edit-note="">
              <FlaskConical className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden />
              <span>{SAVE_THEN_TRIAL_TEXT}</span>
            </p>
          )
        ) : null}

        {view === 'trial' || view === 'performance' ? (
          // Round 19 (SPEC §5.1): in the Trial and Performance views Applies when is one line,
          // so the reading sits above the fold; the conditions open on request.
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm" data-applies-collapsed="">
            <span className="text-muted-foreground">
              {`Applies when: ${conditionCount(working.applies_when).toLocaleString()} ${conditionCount(working.applies_when) === 1 ? 'condition' : 'conditions'}`}
            </span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 px-2"
              aria-expanded={conditionsOpen}
              onClick={() => setConditionsOpen((v) => !v)}
            >
              {conditionsOpen ? 'Hide conditions' : 'Show conditions'}
            </Button>
          </div>
        ) : null}
        {view !== 'trial' && view !== 'performance' ? null : conditionsOpen ? (
          <AppliesWhenEditor value={working.applies_when} readOnly suggestions={suggestions} issues={appliesIssues} />
        ) : null}
        {view !== 'trial' && view !== 'performance' ? (
          <AppliesWhenEditor
            value={working.applies_when}
            onChange={readOnly ? undefined : (applies_when) => change({ ...working, applies_when })}
            readOnly={readOnly}
            suggestions={suggestions}
            issues={appliesIssues}
          />
        ) : null}

        <div
          className={cn(
            'flex flex-wrap items-center gap-x-4 gap-y-2',
            (view === 'trial' || view === 'performance') && 'surface-panel sticky top-[var(--header-h)] z-20 rounded-lg px-3 py-2',
          )}
          data-view-band={view === 'trial' || view === 'performance' ? 'sticky' : undefined}
        >
          <SegmentedControl<EditorView>
            aria-label="View"
            size="sm"
            value={view}
            onValueChange={switchView}
            options={[
              { value: 'edit', label: readOnly ? 'Steps' : 'Edit' },
              { value: 'preview', label: 'Preview as analyst' },
              { value: 'source', label: 'Source' },
              // Round 17: the Trial view; Round 19: listed for every operator runbook.
              ...(hasTrialView ? [{ value: 'trial' as const, label: 'Trial' }] : []),
              // Round 19: Performance, for a runbook with a version that was ever published.
              ...(hasPerformanceView ? [{ value: 'performance' as const, label: 'Performance' }] : []),
            ]}
          />
          {view === 'trial' && canCases && !trialScoped && trialState.view?.trial ? (
            isPhone ? (
              <Select value={trialTab} onValueChange={(v) => setTrialTab(v as TrialTab)}>
                <SelectTrigger aria-label="Section" className="h-8 w-48" data-trial-tab-select="">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TRIAL_TABS.map((t) => (
                    <SelectItem key={t.value} value={t.value}>
                      {t.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <SegmentedControl<TrialTab>
                aria-label="Trial section"
                size="sm"
                value={trialTab}
                onValueChange={setTrialTab}
                options={TRIAL_TABS.map((t) => ({ value: t.value, label: t.label }))}
              />
            )
          ) : null}
          {!isWide && view !== 'trial' && view !== 'performance' ? (
            <MatchSummaryButton buttonRef={matchButtonRef} state={match.state} preview={match.preview} onOpen={() => setMatchOpen(true)} />
          ) : null}
          {savedStamp ? (
            <span className="ml-auto text-sm text-muted-foreground" data-saved-stamp="">
              {savedStamp}
            </span>
          ) : null}
        </div>

        {view === 'trial' && !canCases ? (
          <Panel as="section" title="Trial" data-trial-panel="no-cases">
            <p className="text-sm text-muted-foreground">{NO_CASES_TRIAL_TEXT}</p>
          </Panel>
        ) : null}

        {view === 'trial' && canCases && trialScoped ? (
          <Panel as="section" title="Trial" data-trial-panel="scope">
            <p className="text-sm text-muted-foreground">{TRIAL_SCOPE_TEXT}</p>
          </Panel>
        ) : null}

        {view === 'trial' && canCases && !trialScoped && !trialState.view ? (
          trialState.status === 'error' ? (
            <Panel as="section" title="Trial" data-trial-panel="error">
              <Callout
                intent="error"
                role="alert"
                title="The trial could not be read"
                action={
                  <Button type="button" variant="outline" size="sm" onClick={trialState.reload}>
                    Retry
                  </Button>
                }
              >
                {trialState.error ?? 'The trial could not be read right now.'}
              </Callout>
            </Panel>
          ) : (
            <div className="surface-panel h-64">
              <RegionLoadingState page="runbooks" layout="panel" label="Loading the trial" />
            </div>
          )
        ) : null}

        {view === 'trial' && canCases && trialState.view ? (
          <React.Suspense
            fallback={
              <div className="surface-panel h-64">
                <RegionLoadingState page="runbooks" layout="panel" label="Loading the trial" />
              </div>
            }
          >
            <div data-trial-view="">
              <TrialPanel
                runbookId={runbookId}
                view={trialState.view}
                username={username}
                titles={libraryTitles}
                refreshKey={trialRefreshKey}
                tab={trialTab}
                onTab={setTrialTab}
                costView={canCost}
                sourcesView={canSources}
                error={trialState.status === 'error' ? trialState.error : null}
                onRetry={trialState.reload}
                emptyAction={emptyTrialAction}
                stepTitles={stepTitles}
              />
            </div>
          </React.Suspense>
        ) : null}

        {view === 'performance' ? (
          <React.Suspense
            fallback={
              <div className="surface-panel h-64">
                <RegionLoadingState page="runbooks" layout="panel" label="Loading performance" />
              </div>
            }
          >
            <div data-performance-view="">
              <PerformancePanel runbookId={runbookId} canCases={canCases} noneLive={!detail?.live && !builtin} />
            </div>
          </React.Suspense>
        ) : null}

        {/* The `hidden` attribute alone loses to the `grid` display class, so the Trial view
            swaps the class too (the editor stays mounted, keeping its place and unsaved edits). */}
        <div
          hidden={view === 'trial' || view === 'performance'}
          className={cn(
            view === 'trial' || view === 'performance' ? 'hidden' : 'grid',
            'min-w-0 items-start gap-4 md:grid-cols-[minmax(15rem,18rem)_minmax(0,1fr)] min-[1680px]:grid-cols-[18rem_minmax(0,1fr)_22rem]',
          )}
          data-editor-layout={isWide ? 'three' : isPhone ? 'phone' : 'two'}
        >
          {/* The outline, and under it the problems: a list that grows or shrinks while someone
              types never moves the field they are typing in. */}
          <div className="min-w-0 space-y-4" data-editor-side="">
            {view === 'edit' || !isPhone ? (
              <Outline
                defn={working}
                selected={selected}
                onSelect={selectStep}
                readOnly={readOnly}
                problems={problemSteps}
                onAddStep={readOnly ? undefined : onAddStep}
                onAddPhase={readOnly ? undefined : onAddPhase}
                onMove={readOnly ? undefined : onMove}
                onDrop={readOnly ? undefined : onDrop}
                onAddedMenuClosed={focusNewStep}
              />
            ) : null}
            <IssuesSummary issues={summaryIssues} defn={working} onGoTo={goTo} total={summaryIssues.length} />
            {view === 'edit' || view === 'source' ? <WarningsSummary warnings={validation?.warnings ?? []} /> : null}
          </div>
          {mainPane ? <div className="min-w-0">{mainPane}</div> : null}
          {isWide ? <MatchColumn {...matchProps} /> : null}
        </div>

        {isPhone ? (
          <Sheet open={stepSheetOpen && view === 'edit'} onOpenChange={setStepSheetOpen}>
            {/* `pt-12` keeps the sheet's close button above the step panel, clear of its
                "Read only" note and header actions. */}
            <SheetContent
              side="right"
              size="full"
              className="overflow-y-auto p-3 pt-12"
              data-step-sheet=""
              onOpenAutoFocus={(event) => {
                const target = sheetFocus.current;
                sheetFocus.current = null;
                if (!target) return;
                event.preventDefault();
                window.setTimeout(() => focusField(target.stepId, target.field), 0);
              }}
              onCloseAutoFocus={(event) => {
                const item = outlineItem(rootRef.current, selected);
                if (!item) return;
                event.preventDefault();
                item.focus();
              }}
            >
              <SheetHeader className="sr-only">
                <SheetTitle>{selected === DETAILS_ID ? 'Edit the runbook details' : `Edit step ${stepNumber(working, selected).toLocaleString()}`}</SheetTitle>
                <SheetDescription>Edit the selected part of the runbook.</SheetDescription>
              </SheetHeader>
              {stepPane}
            </SheetContent>
          </Sheet>
        ) : null}

        {!isWide ? (
          <Sheet open={matchOpen} onOpenChange={setMatchOpen}>
            <SheetContent side="right" size="default" className="overflow-y-auto" data-match-sheet="" onCloseAutoFocus={returnTo(matchButtonRef)}>
              <SheetHeader>
                <SheetTitle>Which cases would this match?</SheetTitle>
                <SheetDescription>This version tested against recent cases.</SheetDescription>
              </SheetHeader>
              <MatchResults {...matchProps} className="p-6" />
            </SheetContent>
          </Sheet>
        ) : null}

        {detail && !isNew ? (
          <HistorySheet
            open={historyOpen}
            onOpenChange={setHistoryOpen}
            detail={detail}
            username={username}
            // Restore as draft also starts a new version of a retired runbook: the draft waits
            // beside the retired version until a publisher restores the runbook.
            canRestore={canManage && !demo && !builtin}
            restoreBlocked={changed ? 'Save or discard your changes first, so restoring a version does not replace them.' : null}
            onRestore={restoreVersion}
            returnFocusRef={historyReturn}
            trials={trialHistoryLines(trialState.view, formatDay, (name) => who(name, username))}
          />
        ) : null}

        <ConfirmDialog
          open={discardOpen}
          onOpenChange={setDiscardOpen}
          title="Discard this draft?"
          description={
            detail?.live
              ? 'The draft is deleted. The live version stays as it is.'
              : retired
                ? // This page shows the retired version, not the draft, so the draft is named.
                  `Draft v${(detail?.draft?.version ?? 0).toLocaleString()} is deleted. The retired v${(version?.version ?? 0).toLocaleString()} stays as it is.`
                : 'This runbook was never published, so discarding the draft removes it.'
          }
          confirmLabel="Discard draft"
          destructive
          returnFocusRef={moreTriggerRef}
          onConfirm={() => void discard()}
        />

        <ConfirmDialog
          open={leaveSourceTo !== null}
          onOpenChange={(open) => {
            if (!open) setLeaveSourceTo(null);
          }}
          title="Leave the Markdown with problems?"
          description="The Markdown does not read as a runbook, so your last changes there are not kept. The outline keeps the last version that read correctly."
          confirmLabel="Leave and lose those changes"
          cancelLabel="Keep editing the Markdown"
          returnFocusRef={leaveSourceReturn}
          onConfirm={() => {
            const next = leaveSourceTo;
            setLeaveSourceTo(null);
            if (next) showView(next);
          }}
        />

        <Dialog open={rejectOpen} onOpenChange={setRejectOpen}>
          <DialogContent onCloseAutoFocus={returnTo(moreTriggerRef)}>
            <DialogHeader>
              <DialogTitle>Send back to draft</DialogTitle>
              <DialogDescription>
                {activeTrial
                  ? 'The author sees your reason on the draft. Nothing is published, and the trial ends; its figures are kept.'
                  : 'The author sees your reason on the draft. Nothing is published.'}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-1.5">
              <Label htmlFor="runbook-reject-reason">Reason</Label>
              <Textarea
                id="runbook-reject-reason"
                rows={3}
                maxLength={RUNBOOK_LIMITS.reason}
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setRejectOpen(false)}>
                Cancel
              </Button>
              <Button
                type="button"
                onClick={() => void reject()}
                disabled={!rejectReason.trim()}
                aria-busy={busy === 'reject' || undefined}
                {...softDisabled(writeBusy)}
              >
                Send back
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
        {publishable && !isNew ? (
          <>
            <StartTrialDialog
              open={startTrialOpen}
              onOpenChange={setStartTrialOpen}
              runbookId={runbookId}
              version={publishable.version}
              onStart={startTrial}
              busy={busy === 'start-trial'}
              returnFocusRef={trialButtonRef}
              demo={demo}
            />
            <StopTrialDialog
              open={stopTrialOpen}
              onOpenChange={setStopTrialOpen}
              version={activeTrial?.version ?? publishable.version}
              thenEdit={stopTrialMode === 'edit'}
              onStop={(reason) => stopTrial(reason, stopTrialMode === 'edit')}
              busy={busy === 'stop-trial'}
              returnFocusRef={stopTrialMode === 'edit' ? stopEditRef : moreTriggerRef}
              demo={demo}
            />
            <PublishFromTrialDialog
              open={publishTrialOpen}
              onOpenChange={(open) => {
                setPublishTrialOpen(open);
                if (open) setPublishReasonRequired(false);
              }}
              version={publishable.version}
              view={trialState.view}
              scoped={trialScoped}
              reasonRequired={publishReasonRequired}
              onPublish={publishFromTrial}
              busy={busy === 'publish'}
              returnFocusRef={trialButtonRef}
            />
          </>
        ) : null}
        {detail?.live && !isNew && !builtin ? (
          <MoveBackDialog
            open={moveBackOpen}
            onOpenChange={setMoveBackOpen}
            runbookId={runbookId}
            liveVersion={detail.live.version}
            onMove={moveBackToTrial}
            busy={busy === 'return-to-trial'}
            demo={demo}
            username={username}
            returnFocusRef={moveBackReturn}
            onFocusAfterSuccess={() => focusFirstHeading('[data-trial-view]')}
          />
        ) : null}
      </div>
      <LiveRegion />
    </>
  );
}

export default RunbookEditor;
