/**
 * Round 21 (KGD-D7, SPEC 5.7.3 and 5.9.3): a connector's `setup_help` as text. Lines that
 * start `N. ` form one ordered list, in order; every other line is a paragraph; a leading run
 * of `#` and a space (an older plugin's Markdown heading) is stripped. Inline marks
 * (`**UI name**` and `` `code` ``) render through `InlineMarks` (`marks.tsx`), and every
 * other character is shown as text. Never `dangerouslySetInnerHTML`.
 */
import { cn } from '@/lib/cn';
import { InlineMarks } from './marks';

type Block = { kind: 'list'; start: number; items: string[] } | { kind: 'para'; text: string };

const STEP = /^(\d+)\.\s+/;
const HEADING = /^#{1,6}\s+/;

/** The setup text split into paragraphs and one or more ordered lists. */
export function setupHelpBlocks(text: string | null | undefined): Block[] {
  const blocks: Block[] = [];
  for (const raw of (text ?? '').split('\n')) {
    const line = raw.trim().replace(HEADING, '');
    if (!line) continue;
    const step = STEP.exec(line);
    if (step) {
      const item = line.slice(step[0].length);
      const last = blocks[blocks.length - 1];
      if (last && last.kind === 'list') last.items.push(item);
      // A list that resumes after a paragraph keeps the number its text gives.
      else blocks.push({ kind: 'list', start: Number(step[1]) || 1, items: [item] });
    } else {
      blocks.push({ kind: 'para', text: line });
    }
  }
  return blocks;
}

/**
 * The blocks without the lines `omit` names (a list keeps its first number, so a list whose
 * first line went still starts where the text started it), and without any block left empty.
 */
export function omitLines(blocks: Block[], omit?: (line: string) => boolean): Block[] {
  if (!omit) return blocks;
  const out: Block[] = [];
  for (const block of blocks) {
    if (block.kind === 'para') {
      if (!omit(block.text)) out.push(block);
      continue;
    }
    const items = block.items.filter((item) => !omit(item));
    if (items.length) out.push({ ...block, items });
  }
  return out;
}

export function SetupHelpText({
  text,
  className,
  omit,
}: {
  text: string | null | undefined;
  className?: string;
  /** Lines the host already says elsewhere, left out here. */
  omit?: (line: string) => boolean;
}) {
  const blocks = omitLines(setupHelpBlocks(text), omit);
  if (!blocks.length) return null;
  return (
    <div className={cn('space-y-2 text-sm text-muted-foreground', className)} data-testid="setup-help-text">
      {blocks.map((block, i) =>
        block.kind === 'list' ? (
          <ol key={i} start={block.start === 1 ? undefined : block.start} className="list-decimal space-y-1.5 pl-5">
            {block.items.map((item, j) => (
              <li key={j}>
                <InlineMarks text={item} />
              </li>
            ))}
          </ol>
        ) : (
          <p key={i}>
            <InlineMarks text={block.text} />
          </p>
        ),
      )}
    </div>
  );
}

export default SetupHelpText;
