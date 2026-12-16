/**
 * The answer's lead (Round 20 CHATUI D31). Pure, over the fixed Markdown AST that
 * `ChatMarkdown` already builds (`parseChatMarkdown`), so no prompt change is needed: the
 * chat prompt already asks the model to lead with the direct answer.
 *
 * When an assistant answer's prose BEGINS with a paragraph of at most 280 characters
 * (counted on its rendered text: inline code and emphasis included, citation markers
 * excluded), that paragraph is the lead, set a step larger (18/28 in the Workspace, 15/24
 * in the Case Manager embed). No lead when the prose begins with a heading, a list, a
 * table, a code block, a quote or a rule. It stays a `<p>`, with no heading semantics.
 *
 * While the first paragraph streams it is the lead; once it grows past 280 characters it
 * switches to the body size ONCE for the rest of the turn (`LeadLatch`), never back. A
 * restored or settled answer is decided once from its saved text.
 */
import type { MdBlock, MdInline } from './ChatMarkdown';

/** The longest first paragraph that reads as a lead. */
export const LEAD_MAX_CHARS = 280;

/** The rendered length of inline nodes (citation markers excluded). */
export function inlineTextLength(nodes: readonly MdInline[]): number {
  let n = 0;
  for (const node of nodes) {
    switch (node.t) {
      case 'text':
      case 'code':
        n += node.v.length;
        break;
      case 'strong':
      case 'em':
      case 'del':
      case 'doc':
        n += inlineTextLength(node.c);
        break;
      case 'url':
        n += node.defanged.length;
        break;
      case 'br':
        n += 1;
        break;
      case 'cite':
      default:
        break;
    }
  }
  return n;
}

/** Whether the prose begins with a paragraph short enough to be its lead. */
export function hasLead(blocks: readonly MdBlock[]): boolean {
  const first = blocks[0];
  return !!first && first.type === 'paragraph' && inlineTextLength(first.inline) <= LEAD_MAX_CHARS;
}

/** Why the prose has no lead, for a streaming turn's one-way switch. */
export function leadTooLong(blocks: readonly MdBlock[]): boolean {
  const first = blocks[0];
  return !!first && first.type === 'paragraph' && inlineTextLength(first.inline) > LEAD_MAX_CHARS;
}

/**
 * The one-way latch of a streaming turn: once its first paragraph passed 280 characters
 * it is body text for the rest of the turn, whatever the text does next.
 */
export class LeadLatch {
  private lost = false;

  /** Whether the lead shows for these blocks (`streaming`: the text is still being written). */
  decide(blocks: readonly MdBlock[], streaming: boolean): boolean {
    if (streaming && leadTooLong(blocks)) this.lost = true;
    if (this.lost) return false;
    return hasLead(blocks);
  }
}
