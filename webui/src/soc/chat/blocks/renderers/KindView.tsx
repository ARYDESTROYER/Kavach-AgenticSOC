/**
 * The kind view control (Round 20 CHATUI D32, SPEC 6.9): over a table whose
 * `record_kind` column holds two kinds or more, the visible label "Rows shown" and the
 * Console's `SegmentedControl` (one tab stop, arrow keys inside) named "Rows shown by
 * kind", with "All kinds" and one option per kind present ("Alerts", "Events",
 * "Undeclared", LOGS's filter words), each with its count of the rows the block HOLDS.
 * Choosing one filters the rows in place (the host announces "Showing {n} of {m} rows
 * ({word})"); the caption, Copy data and every export keep every row; the choice is not
 * stored. On a narrow block the label sits above and the control takes the full width.
 */
import {
  SegmentedControl,
  type SegmentOption,
} from "@/soc/components/SegmentedControl";
import {
  ALL_KINDS_WORD,
  RECORD_KINDS,
  recordKindFilterWord,
  type RecordKind,
} from "../../record-kind-words";

export type KindChoice = "all" | RecordKind;

/** The visible label, and the group's name, which begins with it (WCAG 2.5.3). */
export const ROWS_SHOWN = "Rows shown";
export const ROWS_SHOWN_NAME = "Rows shown by kind";

/** The word a choice reads as ("All kinds", "Alerts"). */
export function kindChoiceWord(choice: KindChoice): string {
  return choice === "all" ? ALL_KINDS_WORD : recordKindFilterWord(choice);
}

/** What the announcer says after a change. */
export function kindViewAnnouncement(
  shown: number,
  total: number,
  choice: KindChoice,
): string {
  return `Showing ${shown} of ${total} rows (${kindChoiceWord(choice)})`;
}

export interface KindViewProps {
  /** The rows held per kind (only kinds with rows get an option). */
  counts: Partial<Record<RecordKind, number>>;
  total: number;
  value: KindChoice;
  onChange: (value: KindChoice) => void;
}

export function KindView({ counts, total, value, onChange }: KindViewProps) {
  const options: SegmentOption<KindChoice>[] = [
    {
      value: "all",
      label: (
        <>
          {ALL_KINDS_WORD} <span className="tabular-nums">{total}</span>
        </>
      ),
    },
    ...RECORD_KINDS.filter((kind) => (counts[kind] ?? 0) > 0).map((kind) => ({
      value: kind,
      label: (
        <>
          {recordKindFilterWord(kind)}{" "}
          <span className="tabular-nums">{counts[kind]}</span>
        </>
      ),
    })),
  ];
  // A container query never styles its own container: the row is the container's child.
  return (
    <div className="@container/kindview mb-3" data-testid="kind-view">
      <div className="flex flex-col gap-2 @[30rem]/kindview:flex-row @[30rem]/kindview:items-center @[30rem]/kindview:gap-2.5">
        <span className="text-xs text-muted-foreground" aria-hidden>
          {ROWS_SHOWN}
        </span>
        <SegmentedControl<KindChoice>
          aria-label={ROWS_SHOWN_NAME}
          size="sm"
          options={options}
          value={value}
          onValueChange={onChange}
          className="flex w-full @[30rem]/kindview:inline-flex @[30rem]/kindview:w-auto [&>*]:flex-1 @[30rem]/kindview:[&>*]:flex-none"
        />
      </div>
    </div>
  );
}
