/**
 * Round 21 (KGD): the two inline marks of guide and setup text, `**UI name**` and
 * `` `code` ``. Every part is a React text node or element; nothing is parsed as markup, so
 * even a value that slipped past the generator renders as text.
 *
 * The same renderer as the What's new `InlineText` (Round 16), held here rather than
 * imported (a deviation from KGD-D25): an import from the key guides would split
 * `InlineText` out of the What's new chunk into one of its own, and the entry chunk's preload
 * list would name it, which KGD may not grow (0 B, SIGNOFF W1). `__tests__/marks.test.tsx`
 * keeps the two renderers in step.
 */
import * as React from 'react';

export function InlineMarks({ text }: { text: string }): React.ReactElement {
  const parts = text.split(/(`[^`]+`|\*\*[^*]+\*\*)/g).filter(Boolean);
  return (
    <>
      {parts.map((part, index) => {
        if (part.length > 2 && part.startsWith('`') && part.endsWith('`')) {
          return (
            <code
              key={index}
              className="rounded border border-border bg-muted px-1 py-0.5 font-mono text-xs text-foreground [overflow-wrap:anywhere]"
            >
              {part.slice(1, -1)}
            </code>
          );
        }
        if (part.length > 4 && part.startsWith('**') && part.endsWith('**')) {
          return (
            <strong key={index} className="font-semibold text-foreground">
              {part.slice(2, -2)}
            </strong>
          );
        }
        return <React.Fragment key={index}>{part}</React.Fragment>;
      })}
    </>
  );
}
