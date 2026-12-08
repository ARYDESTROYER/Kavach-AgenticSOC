/**
 * The Related module's pure reading (Round 18, the visual case Summary): the cases that
 * relate to this one (the triage read's `related`, from the case store only) and the ids
 * correlation linked that the read did not resolve, with how each relates, in our own
 * words, and the mix of their AI verdicts.
 *
 * Titles and numbers are case data (UNTRUSTED), returned as plain strings for the caller to
 * render as text nodes (#9). Read only (#3).
 */
import type { Case, TriageRelatedCase, TriageRelationship } from '@/lib/types';

import { canonicalVerdict, verdictWords } from '@/soc/components/outcome';

import { entityTypeLabel } from '../caseFacts';

export interface RelatedItem {
  case_id: string;
  /** The case number, or the internal id when the read carried none. */
  label: string;
  title: string;
  /** The canonical verdict token, or null. */
  verdict: string | null;
  verdictWords: string;
  /** The row's short verdict word ("Needs human"); the whole words are its title. */
  verdictShort: string;
  status: string | null;
  /** "Same user · same rule", "Linked by correlation". */
  relationWords: string;
}

/** The verdict classes the mix bar draws, in its order. */
export const MIX_ORDER = ['TRUE_POSITIVE', 'NEEDS_HUMAN', 'FALSE_POSITIVE', 'NONE'] as const;
export type MixKey = (typeof MIX_ORDER)[number];

export interface RelatedReading {
  items: RelatedItem[];
  mix: Array<{ key: MixKey; words: string; count: number }>;
  /** The mix bar's accessible name: the whole reading. */
  name: string;
}

const MIX_WORDS: Readonly<Record<MixKey, string>> = {
  TRUE_POSITIVE: 'true positive',
  NEEDS_HUMAN: 'needs human review',
  FALSE_POSITIVE: 'false positive',
  NONE: 'not assessed',
};

/** How a related case relates, in words: "Same user · same rule", "Linked by correlation". */
export function relationshipWords(tokens: readonly TriageRelationship[], entityType: string | null | undefined): string {
  const parts: string[] = [];
  if (tokens.includes('same_entity')) {
    const type = String(entityType || '').trim();
    const label = type ? entityTypeLabel(type) : '';
    // Acronyms stay as they are ("Same IP"); other types read in lower case ("Same user").
    parts.push(`Same ${!label ? 'entity' : label === label.toUpperCase() ? label : label.toLowerCase()}`);
  }
  if (tokens.includes('correlated')) parts.push(parts.length ? 'linked by correlation' : 'Linked by correlation');
  if (tokens.includes('same_rule')) parts.push(parts.length ? 'same rule' : 'Same rule');
  return parts.join(' · ');
}

function mixKey(verdict: string | null): MixKey {
  if (verdict === 'TRUE_POSITIVE' || verdict === 'FALSE_POSITIVE' || verdict === 'NEEDS_HUMAN') return verdict;
  return 'NONE';
}

/**
 * The Related reading: the triage read's related cases (correlation linked first, then the
 * same entity), then any correlation-linked id the read did not resolve, never the case
 * itself and never one twice.
 */
export function relatedReading(c: Case, related: readonly TriageRelatedCase[] | null | undefined): RelatedReading {
  const entityType = String(c.entity?.type || c.entity_type || '');
  const seen = new Set<string>([c.case_id]);
  const items: RelatedItem[] = [];
  for (const r of related ?? []) {
    if (!r?.case_id || seen.has(r.case_id)) continue;
    seen.add(r.case_id);
    const verdict = canonicalVerdict(r.verdict);
    items.push({
      case_id: r.case_id,
      label: r.case_number || r.case_id,
      title: r.title || '',
      verdict,
      verdictWords: verdict ? verdictWords(verdict) : 'Not assessed',
      verdictShort: verdict === 'NEEDS_HUMAN' ? 'Needs human' : verdict ? verdictWords(verdict) : 'Not assessed',
      status: r.status,
      relationWords: relationshipWords(r.relationship ?? [], entityType),
    });
  }
  for (const rid of Array.isArray(c.related_case_ids) ? c.related_case_ids : []) {
    if (typeof rid !== 'string' || !rid || seen.has(rid)) continue;
    seen.add(rid);
    items.push({
      case_id: rid,
      label: rid,
      title: '',
      verdict: null,
      verdictWords: 'Not read',
      verdictShort: 'Not read',
      status: null,
      relationWords: 'Linked by correlation',
    });
  }
  const counts = new Map<MixKey, number>();
  for (const item of items) counts.set(mixKey(item.verdict), (counts.get(mixKey(item.verdict)) ?? 0) + 1);
  const mix = MIX_ORDER.filter((k) => counts.get(k)).map((key) => ({ key, words: MIX_WORDS[key], count: counts.get(key) ?? 0 }));
  const name = items.length
    ? `${items.length} related case${items.length === 1 ? '' : 's'}: ${mix.map((m) => `${m.count} ${m.words}`).join(', ')}.`
    : 'No related case.';
  return { items, mix, name };
}
