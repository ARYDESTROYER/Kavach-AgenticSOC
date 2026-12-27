/**
 * ScopeLine: the phone toolbar's second line (Round 20 CHATUI D35, 6.11): what a question
 * searches, in the composer's scope chips' own words ("Read-only · All sources · Auto",
 * any @-scopes as "+ n"), as ONE button that opens the composer's scope editor. On a phone
 * the composer merges its chips into a lock and "Scope", so what a question searches
 * would otherwise be out of sight. The editor opens anchored to the composer's Scope chip,
 * as always; closed after this line opened it, it hands focus back to this line. The
 * line only reads the engine's scope state (through the controls' published words) and
 * never changes it. Source names are operator-configured text, rendered as text (#9).
 */
import { ChevronDown, Lock } from 'lucide-react';

import { cn } from '@/lib/cn';
import { focusRing } from '@/lib/ui-recipes';
import { openScopeEditor, useScopeWords, type ScopeWords } from '../composer/ScopeControls';

/** The visible words, in order: "Read-only", the source scope, the time range, "+ n". */
export function scopeLineWords(words: ScopeWords): string[] {
  const out = ['Read-only', words.source, words.time];
  if (words.scopes > 0) out.push(`+ ${words.scopes}`);
  return out;
}

/** The accessible name: the visible words first (WCAG 2.5.3), then what the button does. */
export function scopeLineName(words: ScopeWords): string {
  return `${scopeLineWords(words).join(', ')}. Change the scope`;
}

function Dot() {
  return <span aria-hidden="true" className="size-[3px] shrink-0 rounded-full bg-muted-foreground/70" />;
}

export function ScopeLine({ className }: { className?: string }) {
  const words = useScopeWords();
  return (
    <button
      type="button"
      onClick={(event) => openScopeEditor(event.currentTarget)}
      aria-label={scopeLineName(words)}
      className={cn(
        // 24px tall (WCAG 2.5.8): it sits right under the title's own 24px target.
        'inline-flex min-h-6 max-w-full min-w-0 items-center gap-1 rounded-sm text-xs text-muted-foreground transition-colors duration-ui hover:text-foreground',
        focusRing,
        className,
      )}
      data-testid="chat-scope-line"
      // Round 21 (TOUR S19): on a phone the chat tour's scope step points at this line, at the
      // top of the page, not at the merged chip in the docked composer.
      data-tour="chat.scope"
    >
      <Lock className="size-[11px] shrink-0" aria-hidden="true" />
      <span className="shrink-0">Read-only</span>
      <Dot />
      <span className="min-w-0 truncate">{words.source}</span>
      <Dot />
      <span className="shrink-0 whitespace-nowrap">{words.time}</span>
      {words.scopes > 0 ? <span className="shrink-0 whitespace-nowrap">{`+ ${words.scopes}`}</span> : null}
      <ChevronDown className="size-3 shrink-0" aria-hidden="true" />
    </button>
  );
}
