/**
 * ConnectorPicker (Round 19 SRC, sources SPEC 5.4 step 1; Round 21 SRC SPEC 6.1): the
 * catalogue of what Agentic SOC can read or receive, shared by Add a source and Browse
 * connectors (the cards are the same in both).
 *
 * Top to bottom: a search field over products and connectors; the vendor presets in product
 * groups (Firewalls, Endpoint, Identity and sign-in, Cloud, Network monitoring, Operating
 * systems, Standard formats, Log pipelines; an empty group is left out); "Or choose a
 * connector" and the connectors in their six groups; the reserved types this backend does not
 * read yet ("Not built yet", computed, not focusable); and the trademark notice.
 *
 * A card is one bordered button with no inner chip: the mark, the title (two lines at most),
 * how it ingests, a preset's capability glyph and word, and the summary or the description's
 * first sentence in plain words (`cardSentence`, three lines at most). A connector this backend saves but cannot read
 * says so from its manifest's `read_support` (KGD C2). The cards are one tab stop (a roving tab
 * index across products then connectors): arrow keys, Home and End move, Enter chooses;
 * ArrowDown in Search moves to the first match and Enter there chooses it. Catalogue text is
 * plain text; marks and glyphs are decorative (the words name everything).
 */
import * as React from 'react';
import { AlignLeft, CircleCheck, CircleDashed, Search, type LucideIcon } from 'lucide-react';

import type { ConnectorManifest, ConnectorPreset, PresetCapability } from '@/lib/types';
import { cn } from '@/lib/cn';
import { CategoryMark, hasCategoryMark } from '@/design-system/category-mark';
import { SourceMark } from '@/design-system/source-mark';
import {
  CAPABILITY_WORD,
  NOT_BUILT_SENTENCE,
  notBuiltYet,
  OTHER_PRODUCTS,
  PRESET_GROUPS,
  presetEntries,
  presetGroupLabel,
  reservedName,
  TRADEMARK_NOTICE,
} from '@/soc/sources/presets';
import { Input } from '@/ui/input';

const GROUPS: { id: string; label: string }[] = [
  { id: 'siem', label: 'SIEM and log stores' },
  { id: 'edr_xdr', label: 'EDR and XDR' },
  { id: 'transport', label: 'Network transports' },
  { id: 'queue', label: 'Message queues' },
  { id: 'object_store', label: 'Object stores' },
  { id: 'file', label: 'Files' },
];

const INGEST_WORD: Record<string, string> = {
  pull: 'Pull',
  push_http: 'HTTP push',
  push_syslog: 'Syslog listener',
  push_socket: 'Socket listener',
  queue: 'Queue consumer',
  object_store: 'Object store',
  stream: 'Stream',
};

export function ingestWord(manifest: ConnectorManifest): string {
  // A file connector tails local files; its first mode reuses the object store cursor (SRC2 X7).
  if (String(manifest.category) === 'file') return 'File tail';
  const first = (manifest.ingest_modes ?? [])[0];
  return INGEST_WORD[String(first)] ?? 'Receiver';
}

export const CAPABILITY_GLYPH: Record<PresetCapability, LucideIcon> = {
  fields_mapped: CircleCheck,
  partly_mapped: CircleDashed,
  message_only: AlignLeft,
};

/**
 * The card's one line before Round 21: the description's first sentence, cut at a word near
 * 90 characters. Kept for other callers; the catalogue now shows the first sentence in full.
 */
export function oneLine(description: string | null | undefined, fallback: string): string {
  const text = String(description ?? '').replace(/\s+/g, ' ').trim();
  if (!text) return fallback;
  const first = text.split(/(?<=[.!?])\s/)[0].replace(/\s*\([^)]*\)/g, '').replace(/[.!?]$/, '');
  if (first.length <= 90) return first;
  const cut = first.slice(0, 90);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), 60)).replace(/[,;:]$/, '')}...`;
}

/** The description's first sentence, whole (no cut; the card clamps it to three lines). */
export function firstSentence(description: string | null | undefined, fallback: string): string {
  const text = String(description ?? '').replace(/\s+/g, ' ').trim();
  if (!text) return fallback;
  return text.split(/(?<=[.!?])\s+(?=[A-Z])/)[0];
}

/**
 * Plain card sentences where a manifest's first sentence is about the transport's internals
 * (SRC2 X7). The detail view keeps the full manifest description.
 */
const PLAIN_SENTENCE: Record<string, string> = {
  hec: "Receives the Splunk HTTP Event Collector format at this source's own address.",
};

/**
 * A card's one plain sentence (SRC2 X7): the description's first sentence without its
 * parenthetical asides and without what follows a semicolon (cursor notes, acknowledgement
 * details, format lists), ending with a full stop. Never cut mid-word; the card clamps lines.
 */
export function cardSentence(manifest: Pick<ConnectorManifest, 'source_type' | 'description'>): string {
  const plain = PLAIN_SENTENCE[String(manifest.source_type)];
  if (plain) return plain;
  const first = firstSentence(manifest.description, String(manifest.source_type));
  const bare = first
    .replace(/\s*\([^)]*\)/g, '')
    .split(';')[0]
    .replace(/\s+([,.])/g, '$1')
    .trim()
    .replace(/[.!?,:]+$/, '');
  return bare ? `${bare}.` : String(manifest.source_type);
}

/** Whether every word of the query is in the text (lower case, substrings). */
function matches(tokens: string[], haystack: string): boolean {
  const text = haystack.toLowerCase();
  return tokens.every((t) => text.includes(t));
}

type Card =
  | { kind: 'preset'; key: string; preset: ConnectorPreset; manifest: ConnectorManifest }
  | { kind: 'connector'; key: string; manifest: ConnectorManifest };

/** The stable key of a card, for focus return (`data-card-key`). */
export function presetCardKey(preset: Pick<ConnectorPreset, 'id'>): string {
  return `preset:${preset.id}`;
}
export function connectorCardKey(manifest: Pick<ConnectorManifest, 'source_type'>): string {
  return `connector:${manifest.source_type}`;
}

export interface ConnectorPickerProps {
  connectors: ConnectorManifest[];
  onSelect: (manifest: ConnectorManifest) => void;
  /** Choose a vendor preset (absent: presets are not listed). */
  onSelectPreset?: (preset: ConnectorPreset, manifest: ConnectorManifest) => void;
  /** List the reserved types that are not built yet (default true). */
  showPlanned?: boolean;
  /** The group heading level, one below the step or sheet heading (default 3). */
  headingLevel?: 3 | 4;
  /**
   * Source types this Demo simulates (its own sources of a type with no connector): their
   * "Not built yet" entries say so, so Browse never contradicts the Sources list behind it.
   */
  simulatedTypes?: readonly string[];
}

export function ConnectorPicker({
  connectors,
  onSelect,
  onSelectPreset,
  showPlanned = true,
  headingLevel = 3,
  simulatedTypes = [],
}: ConnectorPickerProps) {
  const [query, setQuery] = React.useState('');
  const refs = React.useRef<HTMLButtonElement[]>([]);
  const ids = React.useId();
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const Heading = `h${headingLevel}` as 'h3' | 'h4';

  // Products (presets) in their groups; a category this version does not know (a newer
  // server) is listed last under "Other products" rather than left out.
  const presets = onSelectPreset ? presetEntries(connectors) : [];
  const known = new Set<string>(PRESET_GROUPS.flatMap((g) => g.categories));
  const productGroups = [...PRESET_GROUPS, OTHER_PRODUCTS].map((g) => ({
    id: g.id,
    label: g.label,
    cards: presets
      .filter(({ preset }) => (g.id === OTHER_PRODUCTS.id ? !known.has(preset.category) : g.categories.includes(preset.category)))
      .filter(({ preset, manifest }) =>
        matches(
          tokens,
          [
            preset.name,
            preset.vendor,
            ...(preset.keywords ?? []),
            presetGroupLabel(preset.category),
            manifest.display_name,
            ingestWord(manifest),
          ].join(' '),
        ),
      )
      .map(({ preset, manifest }): Card => ({ kind: 'preset', key: presetCardKey(preset), preset, manifest })),
  })).filter((g) => g.cards.length > 0);

  // Connectors in their groups.
  const connectorMatches = connectors.filter((c) => {
    const group = GROUPS.find((g) => g.id === String(c.category))?.label ?? 'Other';
    return matches(tokens, [c.display_name, c.source_type, c.description ?? '', ingestWord(c), group].join(' '));
  });
  const connectorGroups = GROUPS.map((g) => ({
    id: g.id,
    label: g.label,
    cards: connectorMatches
      .filter((c) => String(c.category) === g.id)
      .sort((a, b) => a.display_name.localeCompare(b.display_name))
      .map((manifest): Card => ({ kind: 'connector', key: connectorCardKey(manifest), manifest })),
  }));
  const other = connectorMatches.filter((c) => !GROUPS.some((g) => g.id === String(c.category)));
  if (other.length) {
    connectorGroups.push({
      id: 'other',
      label: 'Other',
      cards: other.map((manifest): Card => ({ kind: 'connector', key: connectorCardKey(manifest), manifest })),
    });
  }
  const shownConnectorGroups = connectorGroups.filter((g) => g.cards.length > 0);

  const flat: Card[] = [...productGroups.flatMap((g) => g.cards), ...shownConnectorGroups.flatMap((g) => g.cards)];
  refs.current = [];
  const [active, setActive] = React.useState(0);
  const current = Math.min(active, Math.max(0, flat.length - 1));
  const simulated = new Set(simulatedTypes);
  const planned = showPlanned
    ? notBuiltYet(connectors).filter((m) => matches(tokens, `${reservedName(m)} ${m.sourceType}`))
    : [];

  const choose = (card: Card) => {
    if (card.kind === 'preset') onSelectPreset?.(card.preset, card.manifest);
    else onSelect(card.manifest);
  };
  const focusAt = (index: number) => {
    const next = Math.max(0, Math.min(flat.length - 1, index));
    setActive(next);
    refs.current[next]?.focus();
  };

  let i = -1;
  const renderGroup = (g: { id: string; label: string; cards: Card[] }) => (
    <section key={g.id} aria-labelledby={`${ids}-${g.id}`} className="space-y-2">
      <Heading id={`${ids}-${g.id}`} className="text-sm font-medium text-muted-foreground">
        {g.label}
      </Heading>
      <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {g.cards.map((card) => {
          i += 1;
          const at = i;
          return (
            <li key={card.key}>
              <CardButton
                card={card}
                tabIndex={at === current ? 0 : -1}
                buttonRef={(el) => {
                  if (el) refs.current[at] = el;
                }}
                onFocus={() => setActive(at)}
                onClick={() => choose(card)}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
                    e.preventDefault();
                    focusAt(at + 1);
                  } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
                    e.preventDefault();
                    focusAt(at - 1);
                  } else if (e.key === 'Home') {
                    e.preventDefault();
                    focusAt(0);
                  } else if (e.key === 'End') {
                    e.preventDefault();
                    focusAt(flat.length - 1);
                  }
                }}
              />
            </li>
          );
        })}
      </ul>
    </section>
  );

  const label = onSelectPreset ? 'Search products and connectors' : 'Search connectors';
  const count = flat.length;
  const status = !tokens.length
    ? ''
    : count === 0
      ? 'No product or connector matches.'
      : count === 1
        ? '1 product or connector matches'
        : `${count} products and connectors match`;

  return (
    <div className="space-y-5" data-testid="connector-catalogue">
      <div className="relative max-w-md">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input
          className="pl-9"
          placeholder={label}
          aria-label={label}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown' && flat.length) {
              e.preventDefault();
              focusAt(0);
            } else if (e.key === 'Enter' && tokens.length && flat.length) {
              // Enter chooses the first match of a search, never a card in an empty field.
              e.preventDefault();
              choose(flat[0]);
            }
          }}
        />
      </div>
      <p className="sr-only" role="status" aria-live="polite">
        {status}
      </p>
      {!connectors.length ? (
        <p className="text-sm text-muted-foreground" data-testid="catalogue-unavailable">
          The connector list is not available. Try again in a moment.
        </p>
      ) : count === 0 && tokens.length ? (
        <p className="text-sm text-muted-foreground">
          No product or connector matches. Try another word, or send any format through Generic Webhook or Syslog.
        </p>
      ) : null}

      {productGroups.map(renderGroup)}
      {productGroups.length && shownConnectorGroups.length ? (
        <p className="border-t border-border pt-4 text-sm text-muted-foreground">Or choose a connector</p>
      ) : null}
      {shownConnectorGroups.map(renderGroup)}

      {planned.length ? (
        <section aria-labelledby={`${ids}-planned`} className="space-y-2 border-t border-border pt-4">
          <Heading id={`${ids}-planned`} className="text-sm font-medium text-muted-foreground">
            Not built yet
          </Heading>
          <ul className="flex flex-wrap gap-x-4 gap-y-2" data-testid="not-built-yet">
            {planned.map((m) => (
              <li key={m.sourceType} className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
                <SourceMark sourceType={m.sourceType} decorative className="size-4" />
                {reservedName(m)}
                {simulated.has(m.sourceType) ? ', simulated in this Demo' : ''}
              </li>
            ))}
          </ul>
          <p className="text-sm text-muted-foreground">{NOT_BUILT_SENTENCE}</p>
        </section>
      ) : null}

      <p className="text-xs text-muted-foreground" data-testid="trademark-notice">
        {TRADEMARK_NOTICE}
      </p>
    </div>
  );
}

function CardButton({
  card,
  tabIndex,
  buttonRef,
  onFocus,
  onClick,
  onKeyDown,
}: {
  card: Card;
  tabIndex: number;
  buttonRef: (el: HTMLButtonElement | null) => void;
  onFocus: () => void;
  onClick: () => void;
  onKeyDown: (e: React.KeyboardEvent<HTMLButtonElement>) => void;
}) {
  const m = card.manifest;
  const title = card.kind === 'preset' ? card.preset.name : m.display_name;
  const body = card.kind === 'preset' ? card.preset.summary : cardSentence(m);
  const Glyph = card.kind === 'preset' ? CAPABILITY_GLYPH[card.preset.capability] : null;
  return (
    <button
      type="button"
      ref={buttonRef}
      tabIndex={tabIndex}
      data-card-key={card.key}
      onFocus={onFocus}
      onClick={onClick}
      onKeyDown={onKeyDown}
      className={cn(
        'flex h-full w-full items-start gap-3 rounded-lg border border-border bg-card p-3 text-left transition-colors',
        'hover:border-primary/60 hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
      )}
    >
      {card.kind === 'preset' && hasCategoryMark(card.preset.category) ? (
        <CategoryMark category={card.preset.category} decorative className="mt-0.5 size-6 text-foreground" />
      ) : (
        <SourceMark sourceType={m.source_type} decorative className="mt-0.5 size-6 text-foreground" />
      )}
      <span className="min-w-0 flex-1 space-y-0.5">
        <span className="line-clamp-2 block text-sm font-semibold text-foreground">{title}</span>
        <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
          <span>{ingestWord(m)}</span>
          {card.kind === 'preset' && Glyph ? (
            <span className="inline-flex items-center gap-1">
              <Glyph className="size-3.5" aria-hidden />
              {CAPABILITY_WORD[card.preset.capability]}
            </span>
          ) : null}
        </span>
        <span className="line-clamp-3 block text-xs text-muted-foreground">{body}</span>
        {card.kind === 'connector' && m.read_support === 'not_yet' ? (
          <span className="block text-xs text-warning-text">Not read by this backend yet</span>
        ) : null}
      </span>
    </button>
  );
}

export default ConnectorPicker;
