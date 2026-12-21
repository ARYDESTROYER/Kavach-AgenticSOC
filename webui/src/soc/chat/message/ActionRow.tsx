/**
 * ActionRow: the one 28px `text-xs` row under a finished answer (Round 20 CHATUI 6.8,
 * D40). It is the Round 13 meta row without its lead: what the agent did and how long it
 * took now sit on the process line at the top of the answer (D5).
 *
 *   wide (the row is at least 30rem):
 *     [Layers Sources 6 · $0.01 · simulated]              [✓ In report][Copy][👍][👎][⋯]
 *   narrow (a phone, a narrow split):
 *     [Copy][👍][👎][⋯]                           [✓][Layers Sources 6 · $0.01 · simulated]
 *
 *  - the provenance group: "Sources n" discloses citations and console links (`Layers`,
 *    the count at 500 in the foreground); the COST opens the usage card, which holds the
 *    tokens; the Demo adds "simulated"; a turn without recorded usage reads "Usage not
 *    recorded", followed by the model and source the turn ran on when the response names
 *    them; a $0 command-free help answer reads "No model call · $0";
 *  - the actions: Copy, the rating pair and ⋯ (Add answer to report, Add to case…, Ask
 *    again), always visible on the latest turn; on older turns they keep their space and
 *    appear on hover or focus-within by OPACITY (never `visibility: hidden`, which would
 *    make Copy unreachable by keyboard, WCAG 2.1.1). The "In report" chip is a state: it
 *    never fades, and on a narrow row it is its glyph alone (named "In report").
 *
 * Each control is rendered once and the DOM follows what the eye sees (WCAG 2.4.3, review
 * C1): once the row's width is measured, a narrow row renders the actions, the chip and
 * then the provenance group, a wide one the reverse, so the tab order runs left to right
 * at every width. Before the first measurement the wide order is reversed by CSS below
 * 30rem (`flex-row-reverse`), so the first frame already looks right. A phone keeps
 * "Sources n · $cost" in sight and nothing moves into ⋯ (D40). The first ghost button of the start
 * edge hangs by its own 8px padding, so its glyph starts on the column edge. The test and
 * capture hooks of the Round 13 row stay: `meta-row`, `usage-trigger`, `answer-more-actions`.
 */
import * as React from "react";
import {
  BriefcaseBusiness,
  Check,
  Copy,
  FileCheck2,
  FilePlus2,
  Layers,
  MoreHorizontal,
  RefreshCw,
} from "lucide-react";

import { cn } from "@/lib/cn";
import { copyText } from "@/lib/clipboard";
import { focusRing } from "@/lib/ui-recipes";
import type { ChatResponse } from "@/lib/types";
import { IconButton } from "@/soc/components/IconButton";
import { useAnnouncer } from "@/soc/components/announcer";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/ui/tooltip";
import { displayText } from "../stream-events";
import type { MessageReportBinding } from "./Message";
import type { RunLogStep } from "./RunLog";
import { UsageCard } from "./UsageCard";
import { COPY_LAST_ANSWER_KEYS } from "./useCopyLastAnswer";

/** The row's ghost buttons: 28px, their glyph 15px, muted (6.8). */
export const ROW_BUTTON =
  "size-7 text-muted-foreground hover:bg-hover hover:text-foreground [&_svg]:size-[15px]";

/** The fallback reason when a binding refuses adds without saying why. */
const REPORT_REFUSED = "The report cannot take more items";

function Dot() {
  return (
    <span
      className="size-[3px] shrink-0 rounded-full bg-muted-foreground/70 forced-colors:bg-[CanvasText]"
      aria-hidden
    />
  );
}

function CopyAnswer({
  text,
  shortcut = false,
}: {
  text: string;
  shortcut?: boolean;
}) {
  const announce = useAnnouncer();
  const [copied, setCopied] = React.useState(false);
  React.useEffect(() => {
    if (!copied) return undefined;
    const timer = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(timer);
  }, [copied]);
  return (
    <IconButton
      label={copied ? "Copied" : "Copy answer"}
      size="sm"
      className={ROW_BUTTON}
      // The newest answer is also copied by Ctrl/⌘+Shift+C (useCopyLastAnswer).
      aria-keyshortcuts={shortcut ? COPY_LAST_ANSWER_KEYS : undefined}
      onClick={() => {
        // Only claim a copy that happened (copyText also works over plain HTTP).
        void copyText(text).then((ok) => {
          if (!ok) return;
          setCopied(true);
          announce("Copied");
        });
      }}
    >
      {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
    </IconButton>
  );
}

/**
 * The "In report" chip (Round 13, SPEC-chat T10): shown while the whole answer is in the
 * report, so the state is visible without opening ⋯. It is the report toggle in its
 * pressed state (ONE stable name, `aria-pressed`); pressing it takes the answer out, and
 * focus then moves to ⋯ (the chip is gone). On a narrow row it is its glyph alone.
 */
function InReportChip({
  report,
  onRemoved,
}: {
  report: MessageReportBinding;
  onRemoved: () => void;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-pressed
          onClick={() => {
            report.onToggleAnswer();
            onRemoved();
          }}
          className={cn(
            "inline-flex h-7 min-w-7 shrink-0 items-center justify-center gap-1 rounded-md text-xs font-medium text-primary hover:bg-hover @[30rem]/meta:px-1.5",
            focusRing,
          )}
          data-testid="answer-in-report"
        >
          <Check className="size-3.5" aria-hidden />
          <span className="sr-only @[30rem]/meta:not-sr-only">In report</span>
        </button>
      </TooltipTrigger>
      <TooltipContent side="top">
        Remove the answer from the report
      </TooltipContent>
    </Tooltip>
  );
}

interface MoreActionsProps {
  report: MessageReportBinding | null;
  onAddToCase: ((opener: HTMLElement | null) => void) | null;
  onAskAgain: (() => void) | null;
  busy: boolean;
  triggerRef?: React.MutableRefObject<HTMLButtonElement | null>;
}

/** The answer's ⋯ menu (Round 13, SPEC-chat T10): Add to report, Add to case and Ask again. */
function MoreActions({
  report,
  onAddToCase,
  onAskAgain,
  busy,
  triggerRef,
}: MoreActionsProps) {
  const ownRef = React.useRef<HTMLButtonElement | null>(null);
  const ref = triggerRef ?? ownRef;
  if (!report && !onAddToCase && !onAskAgain) return null;
  const reportUnavailable =
    !!report && !report.answerInReport && !report.canAdd;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <IconButton
          ref={ref}
          label="More actions"
          size="sm"
          className={ROW_BUTTON}
          tooltip={false}
          data-testid="answer-more-actions"
        >
          <MoreHorizontal aria-hidden />
        </IconButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        {report ? (
          // A full report keeps the item FOCUSABLE (`aria-disabled`, never Radix
          // `disabled`, which roving focus skips) so its reason stays in the reading
          // order; choosing it is answered with that reason by the binding.
          <DropdownMenuItem
            aria-disabled={reportUnavailable || undefined}
            onSelect={report.onToggleAnswer}
            className={cn(reportUnavailable && "text-muted-foreground")}
            data-testid="more-actions-report"
          >
            {report.answerInReport ? (
              <FileCheck2 className="size-3.5" aria-hidden />
            ) : (
              <FilePlus2 className="size-3.5" aria-hidden />
            )}
            <span className="min-w-0">
              {report.answerInReport
                ? "Remove answer from report"
                : "Add answer to report"}
              {reportUnavailable ? (
                <span className="block text-2xs text-muted-foreground">
                  {report.disabledReason ?? REPORT_REFUSED}
                </span>
              ) : null}
            </span>
          </DropdownMenuItem>
        ) : null}
        {onAddToCase ? (
          <DropdownMenuItem
            onSelect={() => onAddToCase(ref.current)}
            data-testid="more-actions-case"
          >
            <BriefcaseBusiness className="size-3.5" aria-hidden />
            Add to case…
          </DropdownMenuItem>
        ) : null}
        {onAskAgain ? (
          <DropdownMenuItem disabled={busy} onSelect={onAskAgain}>
            <RefreshCw className="size-3.5" aria-hidden />
            Ask again
          </DropdownMenuItem>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export interface ActionRowProps {
  response: ChatResponse;
  steps: readonly RunLogStep[];
  /** The Sources disclosure (absent when nothing was cited). */
  sources?: {
    open: boolean;
    onToggle: () => void;
    controls: string;
    count: number;
  } | null;
  /** The answer's text for Copy (null: nothing to copy). */
  copy?: string | null;
  /** Copy is also Ctrl/⌘+Shift+C (the latest answer). */
  copyShortcut?: boolean;
  /** The rating pair (a saved Workspace answer), drawn by the host. */
  rating?: React.ReactNode;
  report?: MessageReportBinding | null;
  onAddToCase?: ((opener: HTMLElement | null) => void) | null;
  onAskAgain?: (() => void) | null;
  busy?: boolean;
  /** Latest turn: actions always visible; older turns: on hover / focus-within. */
  actionsAlwaysVisible?: boolean;
  className?: string;
}

export function ActionRow({
  response,
  steps,
  sources = null,
  copy = null,
  copyShortcut = false,
  rating = null,
  report = null,
  onAddToCase = null,
  onAskAgain = null,
  busy = false,
  actionsAlwaysVisible = false,
  className,
}: ActionRowProps) {
  const moreRef = React.useRef<HTMLButtonElement | null>(null);
  const rowRef = React.useRef<HTMLDivElement>(null);
  const rowWidth = useRowWidth(rowRef);
  const usage = response.usage ?? null;
  const sourceNames = Array.from(
    new Set(steps.flatMap((step) => step.result?.sources ?? [])),
  );
  // Per-turn provenance for a turn without a usage card (display text only).
  const provenance = usage
    ? []
    : [
        displayText(response.effective_model, 60),
        displayText(
          response.effective_source_name || response.effective_source_id,
          60,
        ),
      ].filter(Boolean);
  const simulated =
    usage?.simulated === true &&
    !(usage.calls === 0 && usage.total_tokens === 0);
  const noModel = !!usage && usage.calls === 0 && usage.total_tokens === 0;

  // The provenance group, in reading order: Sources, the cost, "simulated".
  const items: React.ReactNode[] = [];
  if (sources && sources.count > 0) {
    items.push(
      <button
        key="sources"
        type="button"
        className={cn(
          "inline-flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2 hover:bg-hover hover:text-foreground @[30rem]/meta:-ms-2",
          focusRing,
        )}
        aria-expanded={sources.open}
        aria-controls={sources.controls}
        onClick={sources.onToggle}
        data-testid="answer-sources"
      >
        <Layers className="size-3.5 shrink-0" aria-hidden />
        Sources{" "}
        <span className="font-medium text-foreground">{sources.count}</span>
      </button>,
    );
  }
  if (usage) {
    items.push(
      noModel ? (
        <span key="usage" className="whitespace-nowrap">
          No model call · $0
        </span>
      ) : (
        <UsageCard
          key="usage"
          usage={usage}
          sources={sourceNames}
          simulatedOutside
        />
      ),
    );
    if (simulated) {
      // Spoken in the usage figure's name; here so it is always seen.
      items.push(
        <span key="sim" className="shrink-0" aria-hidden>
          simulated
        </span>,
      );
    }
  } else {
    items.push(
      <span key="usage" className="whitespace-nowrap">
        Usage not recorded
      </span>,
    );
  }
  provenance.forEach((value, index) =>
    items.push(
      <span
        key={`p${index}`}
        className={cn(
          "min-w-0 truncate",
          index === 0 && response.effective_model ? "font-mono" : undefined,
        )}
        title={value}
        data-testid="turn-provenance"
      >
        {value}
      </span>,
    ),
  );

  const hasActions =
    !!copy || !!rating || !!report || !!onAddToCase || !!onAskAgain;
  // The provenance group: the start edge of a wide row, the end edge of a narrow one.
  const provenanceGroup = (
    <div
      key="provenance"
      className="flex min-w-0 flex-wrap items-center justify-end gap-x-1.5 gap-y-0.5 @[30rem]/meta:me-auto @[30rem]/meta:justify-start"
      data-testid="answer-provenance"
    >
      {items.map((item, index) => (
        <React.Fragment key={index}>
          {index ? <Dot /> : null}
          {item}
        </React.Fragment>
      ))}
    </div>
  );
  const chip = report?.answerInReport ? (
    <InReportChip
      key="chip"
      report={report}
      onRemoved={() => window.setTimeout(() => moreRef.current?.focus(), 0)}
    />
  ) : null;
  const actionsGroup = hasActions ? (
    <div
      key="actions"
      className={cn(
        "me-auto flex shrink-0 items-center gap-0.5 -ms-1 @[30rem]/meta:me-0 @[30rem]/meta:ms-0 [&_[role=radio]]:size-7 [&_[role=radio]_svg]:size-[15px]",
        !actionsAlwaysVisible &&
          "opacity-0 transition-opacity group-focus-within/turn:opacity-100 group-hover/turn:opacity-100 focus-within:opacity-100 motion-reduce:transition-none",
      )}
      data-actions-visibility={actionsAlwaysVisible ? "always" : "hover"}
      data-testid="answer-actions"
    >
      {copy ? <CopyAnswer text={copy} shortcut={copyShortcut} /> : null}
      {rating}
      <MoreActions
        report={report}
        onAddToCase={onAddToCase}
        onAskAgain={onAskAgain}
        busy={busy}
        triggerRef={moreRef}
      />
    </div>
  ) : null;
  // A narrow row (measured) renders in the order it is seen; until the first measurement
  // the wide order is reversed by CSS below 30rem, which looks the same.
  const narrow = rowWidth !== null && rowWidth < NARROW_ROW_PX;
  // The row is its own size container's CHILD: a container query never styles the
  // container itself, so the 30rem swap lives on the inner flex row.
  return (
    <div
      ref={rowRef}
      className={cn(
        "@container/meta min-w-0 text-xs text-muted-foreground",
        className,
      )}
      data-testid="meta-row"
      data-row-order={
        rowWidth === null ? undefined : narrow ? "narrow" : "wide"
      }
    >
      <div
        className={cn(
          "flex min-h-7 items-center gap-x-2 gap-y-1",
          rowWidth === null
            ? "flex-row-reverse @[30rem]/meta:flex-row"
            : "flex-row",
        )}
        data-meta-row=""
      >
        {narrow
          ? [actionsGroup, chip, provenanceGroup]
          : [provenanceGroup, chip, actionsGroup]}
      </div>
    </div>
  );
}

/**
 * The row's own width, read before paint (a layout effect), so the first frame already has
 * the order it is seen in, and again whenever it resizes; `null` until it has a width (a
 * test without layout keeps the CSS order).
 */
function useRowWidth(ref: React.RefObject<HTMLElement>): number | null {
  const [width, setWidth] = React.useState<number | null>(null);
  React.useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const read = () => {
      const w = Math.round(el.getBoundingClientRect().width);
      if (w > 0) setWidth((prev) => (prev === w ? prev : w));
    };
    read();
    if (typeof ResizeObserver !== "function") return undefined;
    const observer = new ResizeObserver(() => read());
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return width;
}

/** The row's 30rem, in pixels: below it the actions lead and the provenance group ends it. */
const NARROW_ROW_PX = 480;
