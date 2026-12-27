/**
 * Round 21 (SRC SPEC 6.2, 6.4): a vendor preset's setup in the Add a source flow, on a saved
 * source and in Browse connectors.
 *
 * `PresetSetup` opens the Connect or Configure step of a source started from a preset: "Started
 * from the {name} preset" with "Use the plain connector instead", then the sender's steps. A
 * saved source shows the steps alone, closed. `SenderSteps` is the disclosure "Set up the
 * sender": the ordered steps (code spans through `StepText`, text nodes only), the
 * warnings, the links (each opens in a new tab and says so) and the date the steps were
 * verified. Preset text is trusted copy authored in code; nothing is parsed as markup (#9).
 */
import * as React from 'react';
import { ChevronRight, ExternalLink } from 'lucide-react';

import { formatDay } from '@/lib/time';
import { docsArticleUrl } from '@/lib/docs-url';
import { CONSOLE_RELEASE_IDENTITY } from '@/lib/release';
import type { ConnectorPreset, PresetLink } from '@/lib/types';
import { cn } from '@/lib/cn';
import { Callout } from '@/design-system/callout';
import { Button } from '@/ui/button';

/** "22 Dec 2026" for a calendar day the server sends as `YYYY-MM-DD` (no zone: a day). */
export function verifiedDay(iso: string): string {
  const ms = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? Date.parse(`${iso}T00:00:00Z`) : NaN;
  return Number.isNaN(ms) ? iso : formatDay(ms, { zone: 'utc', year: 'always' });
}

/**
 * The disclosure's heading. Always "Set up the sender" (SRC2 X9): the vendor is often not what
 * sends (Windows events ship through Elastic Agent or Winlogbeat, Suricata's vendor is OISF),
 * and the source page's link already says it.
 */
export const SENDER_HEADING = 'Set up the sender';

/** A preset link's address: an allowlisted https page, or a Help Center article (`help:`). */
export function presetLinkHref(link: Pick<PresetLink, 'href'>): string | null {
  const href = link.href.trim();
  if (href.startsWith('help:')) return docsArticleUrl(href.slice(5), CONSOLE_RELEASE_IDENTITY.version);
  // The server allows only https links on its reviewed hosts; anything else is not a link here.
  return /^https:\/\/[^/\s?#@:]+(?:\/[^\s?]*)?$/.test(href) ? href : null;
}

/**
 * A step or warning: text with code spans between backticks, as React text nodes only (no HTML
 * is parsed). The code span rule is What's new's `InlineText`; it is not imported, because a
 * shared import would split that module into a chunk the entry's preload list for What's new
 * names (SRC SPEC 12: no entry bytes).
 */
export function StepText({ text }: { text: string }): React.ReactElement {
  const parts = text.split(/(`[^`]+`)/g).filter(Boolean);
  return (
    <>
      {parts.map((part, index) =>
        part.length > 2 && part.startsWith('`') && part.endsWith('`') ? (
          <code key={index} className="rounded border border-border bg-muted px-1 py-0.5 font-mono text-xs text-foreground [overflow-wrap:anywhere]">
            {part.slice(1, -1)}
          </code>
        ) : (
          <React.Fragment key={index}>{part}</React.Fragment>
        ),
      )}
    </>
  );
}

/** The sender's steps, warnings, links and verified stamp (the disclosure's body). */
export function SenderStepsBody({ preset }: { preset: ConnectorPreset }) {
  return (
    <div className="space-y-3" data-testid="preset-sender-body">
      <ol className="list-decimal space-y-1.5 pl-5 text-sm text-foreground">
        {preset.steps.map((step, i) => (
          <li key={i} className="pl-1">
            <StepText text={step} />
          </li>
        ))}
      </ol>
      {preset.warnings.map((w, i) => (
        <Callout key={i} intent="warning">
          <StepText text={w} />
        </Callout>
      ))}
      {preset.links.length ? (
        <ul className="space-y-1 text-sm">
          {preset.links.map((link) => {
            const href = presetLinkHref(link);
            return (
              <li key={link.href}>
                {href ? (
                  // Inline, so a long label wraps as text with the icon after its last word (SRC2 X8).
                  <a
                    href={href}
                    target="_blank"
                    rel="noreferrer"
                    className="font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {link.label}
                    <ExternalLink className="-mt-0.5 ml-1 inline-block size-3.5 align-middle" aria-hidden />
                    <span className="sr-only">(opens in a new tab)</span>
                  </a>
                ) : (
                  <span className="font-medium text-foreground">{link.label}</span>
                )}
                <span className="text-muted-foreground">, {link.publisher}</span>
              </li>
            );
          })}
        </ul>
      ) : null}
      <p className="text-xs text-muted-foreground">
        Verified on {verifiedDay(preset.verified_on)} against {preset.verified_against}.
      </p>
    </div>
  );
}

export function SenderSteps({
  preset,
  defaultOpen,
  headingLevel = 3,
}: {
  preset: ConnectorPreset;
  defaultOpen: boolean;
  headingLevel?: 3 | 4;
}) {
  const [open, setOpen] = React.useState(defaultOpen);
  const ids = React.useId();
  const Heading = `h${headingLevel}` as 'h3' | 'h4';
  return (
    <div className="rounded-lg border border-border" data-testid="preset-sender-steps">
      <Heading className="text-sm font-semibold text-foreground">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={`${ids}-body`}
          onClick={() => setOpen((o) => !o)}
          className="flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          <ChevronRight className={cn('size-4 shrink-0 text-muted-foreground motion-safe:transition-transform', open && 'rotate-90')} aria-hidden />
          {SENDER_HEADING}
        </button>
      </Heading>
      <div id={`${ids}-body`} hidden={!open} className="border-t border-border px-3 pb-3 pt-3">
        <SenderStepsBody preset={preset} />
      </div>
    </div>
  );
}

export function PresetSetup({
  preset,
  saved,
  onPlain,
  headingLevel = 3,
}: {
  preset: ConnectorPreset;
  /** A saved source: the steps alone, closed, without the callout. */
  saved?: boolean;
  /** "Use the plain connector instead" (a new source only). */
  onPlain?: () => void;
  headingLevel?: 3 | 4;
}) {
  if (saved) return <SenderSteps preset={preset} defaultOpen={false} headingLevel={headingLevel} />;
  return (
    <div className="space-y-3" data-testid="preset-setup">
      <Callout
        intent="intro"
        title={`Started from the ${preset.name} preset`}
        action={
          onPlain ? (
            <Button type="button" variant="link" className="h-auto p-0" onClick={onPlain}>
              Use the plain connector instead
            </Button>
          ) : undefined
        }
      >
        Its settings are filled in. Change anything that differs for your setup.
      </Callout>
      <SenderSteps preset={preset} defaultOpen headingLevel={headingLevel} />
    </div>
  );
}

export default PresetSetup;
