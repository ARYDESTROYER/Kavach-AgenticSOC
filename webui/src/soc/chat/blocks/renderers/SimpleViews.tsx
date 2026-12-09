/**
 * The small answer blocks: `query`, `callout`, `citations`, `guide` and `markdown`.
 *
 * - `query`: CodeBlock with copy and wrap; the query text is untrusted (it can embed log
 *   values) and is only ever text.
 * - `callout`: `ui/alert` as a `role="note"` for every tone. BLOCKS.md asks for
 *   `status`/`alert` live roles, but SPEC §10.9 (which ranks above it) says the transcript
 *   has NO chat-local live regions and every announcement goes through the shell
 *   announcer: a restored conversation with several warning callouts would otherwise
 *   fire assertive announcements as they mount. The tone stays visible (variant + icon).
 *   A retention stub says what expired. The G9 fallback shows its plain `fallback_text`
 *   under the quiet notice.
 * - `citations`: a numbered list; the ONE anchored citations block per message gives
 *   each item an anchor (`#<msgDomId>-cite-n`); internal refs become router links, docs
 *   refs same-origin Help Center links; log/knowledge snippets are fenced in a CodeBlock
 *   and never link.
 * - `guide`: numbered steps, then quiet link buttons built from validated refs only.
 * - `markdown`: rendered by the host's ChatMarkdown when provided; otherwise by the
 *   console's dependency-free Markdown (bold, code, lists — React nodes only, no links).
 */
import * as React from 'react';
import { AlertOctagon, AlertTriangle, CheckCircle2, Clock, Info } from 'lucide-react';

import { cn } from '@/lib/cn';
import { Alert, AlertDescription, AlertTitle } from '@/ui/alert';
import { CodeBlock } from '@/soc/components/CodeBlock';
import { Markdown } from '@/soc/components/Markdown';
import { SegmentedControl } from '@/soc/components/SegmentedControl';

import { RefLink, citationAnchorId, useBlocks } from '../context';
import { plainDocTitle } from '../format';
import { CITATION_KIND_LABEL, QUERY_LANGUAGE_LABEL, queryCaption } from '../labels';
import { calloutTitle } from '../report-headings';
import type { CalloutBlock, CitationsBlock, GuideBlock, MarkdownBlock, QueryBlock, ToneKey } from '../schema';
import { EXPIRED_TEXT, FALLBACK_TEXT, isDocRef } from '../schema';

/**
 * The native request body as the analyst reads it: indented JSON when it parses, else the
 * exact text (Round 18, BLOCKS amendment 40). Never interpreted: it is shown and copied.
 */
export function readableDsl(dsl: string): string {
  try {
    const parsed: unknown = JSON.parse(dsl);
    return parsed !== null && typeof parsed === 'object' ? JSON.stringify(parsed, null, 2) : dsl;
  } catch {
    return dsl;
  }
}

type QueryShown = 'query' | 'dsl';

// The caption ("ES|QL · Elastic · 12 hits") is the pure `queryCaption` in `labels.ts`,
// shared with the report exports, which must not import a renderer. A query that ran as
// a native request (Round 18) offers its Query DSL beside the readable rendering: one
// code block, switched in place, with the copy button taking what is shown. Print and
// the static exports draw the readable query only.
export function QueryView({ block, staticMode = false }: { block: QueryBlock; staticMode?: boolean }) {
  const [shown, setShown] = React.useState<QueryShown>('query');
  const dsl = !staticMode && block.dsl ? readableDsl(block.dsl) : null;
  if (!dsl) {
    return <CodeBlock value={block.query} caption={queryCaption(block)} wrap maxHeightClassName="max-h-64" data-testid="block-query" />;
  }
  const language = QUERY_LANGUAGE_LABEL[block.language];
  return (
    <div className="flex min-w-0 flex-col gap-2" data-testid="block-query-switch">
      <SegmentedControl<QueryShown>
        size="sm"
        aria-label="Query view"
        value={shown}
        onValueChange={setShown}
        options={[
          { value: 'query', label: language },
          { value: 'dsl', label: 'Query DSL' },
        ]}
        className="self-start"
      />
      {shown === 'dsl' ? (
        <CodeBlock
          value={dsl}
          copyValue={dsl}
          caption={queryCaption({ ...block, language: 'dsl' })}
          maxHeightClassName="max-h-80"
          data-testid="block-query-dsl"
        />
      ) : (
        <CodeBlock value={block.query} caption={queryCaption(block)} wrap maxHeightClassName="max-h-64" data-testid="block-query" />
      )}
    </div>
  );
}

const TONE: Record<ToneKey, { variant: 'info' | 'success' | 'warning' | 'destructive'; icon: React.ReactNode }> = {
  info: { variant: 'info', icon: <Info aria-hidden /> },
  success: { variant: 'success', icon: <CheckCircle2 aria-hidden /> },
  warning: { variant: 'warning', icon: <AlertTriangle aria-hidden /> },
  critical: { variant: 'destructive', icon: <AlertOctagon aria-hidden /> },
};

// The title a callout draws lives with the pure Brief heading rule (shared with the
// report exports, which must not import a renderer).
export { calloutTitle } from '../report-headings';

export function CalloutView({ block }: { block: CalloutBlock }) {
  const title = calloutTitle(block);
  if (block.expired) {
    return (
      <Alert variant="default" role="note" icon={<Clock aria-hidden />} data-testid="block-expired" className="text-muted-foreground">
        <AlertTitle className="text-sm">{title}</AlertTitle>
        <AlertDescription className="text-xs">{EXPIRED_TEXT}</AlertDescription>
      </Alert>
    );
  }
  const fallback = block.text === FALLBACK_TEXT;
  const tone = TONE[block.tone];
  return (
    <Alert
      variant={fallback ? 'default' : tone.variant}
      role="note"
      icon={fallback ? <Info aria-hidden /> : tone.icon}
      data-testid={fallback ? 'block-fallback' : 'block-callout'}
      data-tone={block.tone}
      className={cn('py-2.5', fallback && 'text-muted-foreground')}
    >
      {title ? <AlertTitle className="text-sm proportional-nums">{title}</AlertTitle> : null}
      <AlertDescription className="whitespace-pre-line break-words text-sm proportional-nums">{block.text}</AlertDescription>
      {fallback && block.fallback_text ? (
        <AlertDescription className="mt-1 whitespace-pre-line break-words text-sm text-foreground proportional-nums">{block.fallback_text}</AlertDescription>
      ) : null}
    </Alert>
  );
}

export function CitationsView({ block, anchored = true }: { block: CitationsBlock; anchored?: boolean }) {
  const { domId } = useBlocks();
  // A repeated `n` anchors only its first item, so no DOM id is ever minted twice.
  const firstOfN = new Set<number>();
  return (
    <ol className="space-y-2 text-sm" data-testid="block-citations">
      {block.items.map((it, i) => {
        const fenced = it.kind === 'log' || it.kind === 'knowledge';
        const anchor = anchored && !firstOfN.has(it.n);
        firstOfN.add(it.n);
        return (
          <li key={`${it.n}-${i}`} id={anchor ? citationAnchorId(domId, it.n) : undefined} className="flex min-w-0 gap-2 scroll-mt-16">
            <span className="w-6 shrink-0 text-right tabular-nums text-muted-foreground">[{it.n}]</span>
            <div className="min-w-0 flex-1">
              <span className="mr-1.5 text-2xs font-semibold uppercase tracking-wide text-muted-foreground">{CITATION_KIND_LABEL[it.kind]}</span>
              {it.ref && !fenced ? (
                <RefLink refValue={it.ref}>{it.label}</RefLink>
              ) : (
                <span className={cn(fenced ? 'font-mono text-xs' : 'proportional-nums')}>{it.label}</span>
              )}
              {it.snippet ? (
                fenced ? (
                  <CodeBlock value={it.snippet} copyable={false} wrap maxHeightClassName="max-h-28" className="mt-1 [&_pre]:p-2 [&_pre]:text-xs" />
                ) : (
                  <p className="mt-0.5 break-words text-xs text-muted-foreground proportional-nums">{it.snippet}</p>
                )
              ) : null}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export function GuideView({ block }: { block: GuideBlock }) {
  return (
    <div className="flex min-w-0 flex-col gap-2" data-testid="block-guide">
      {block.steps.length ? (
        <ol className="list-decimal space-y-1 pl-5 text-sm proportional-nums">
          {block.steps.map((s, i) => (
            <li key={i} className="whitespace-pre-line break-words">
              {s.text}
            </li>
          ))}
        </ol>
      ) : null}
      {block.links.length ? (
        <ul className="flex flex-wrap gap-2">
          {block.links.map((l, i) => (
            <li key={i}>
              <RefLink
                refValue={l.ref}
                className="inline-flex h-7 items-center rounded-md border border-input px-2.5 text-xs text-foreground no-underline hover:bg-muted hover:no-underline"
              >
                {isDocRef(l.ref) ? `Read: ${plainDocTitle(l.label)}` : l.label}
              </RefLink>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

export function MarkdownView({ block }: { block: MarkdownBlock }) {
  const { renderMarkdown } = useBlocks();
  return (
    <div className="min-w-0 break-words text-sm leading-relaxed text-foreground proportional-nums" data-testid="block-markdown">
      {renderMarkdown ? renderMarkdown(block.text) : <Markdown text={block.text} className="space-y-0.5" />}
    </div>
  );
}
