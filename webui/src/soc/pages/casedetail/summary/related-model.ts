/**
 * The Related module's pure reading (Round 18, the visual case Summary): the cases that
 * relate to this one (the triage read's `related`, from the case store only) and the ids
 * correlation linked that the read did not resolve, with how each relates, in our own
 * words, and the mix of their AI verdicts. An id the read did not resolve is "not read",
 * its own class, never "not assessed"; at most five rows show, the rest are counted.
 *
 * Titles and numbers are case data (UNTRUSTED), returned as plain strings for the caller to
 * render as text nodes (#9). Read only (#3).
 */
import type { Case, TriageRelatedCase, TriageRelationship } from '@/lib/types';
import type { Campaign } from '@/soc/pages/Campaigns.api';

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
  /** The triage read resolved this case (its verdict, title and status are known). */
  read: boolean;
}

/**
 * The verdict classes the mix bar draws, in its order. `NOT_READ` is a case correlation
 * linked whose verdict the Summary did not read (the triage read had not answered, failed,
 * or it was past the five the read resolves): never counted as "not assessed".
 */
export const MIX_ORDER = ['TRUE_POSITIVE', 'NEEDS_HUMAN', 'FALSE_POSITIVE', 'NONE', 'NOT_READ'] as const;
export type MixKey = (typeof MIX_ORDER)[number];

export interface RelatedReading {
  /** The rows shown: at most {@link RELATED_ROWS_MAX}, the cases read first. */
  items: RelatedItem[];
  /** Related cases not shown as rows (on Evidence's Related cases). */
  more: number;
  /** Every related case the mix counts (the rows and the rest). */
  total: number;
  mix: Array<{ key: MixKey; words: string; count: number }>;
  /** The mix bar's accessible name: the whole reading. */
  name: string;
}

const MIX_WORDS: Readonly<Record<MixKey, string>> = {
  TRUE_POSITIVE: 'true positive',
  NEEDS_HUMAN: 'needs human review',
  FALSE_POSITIVE: 'false positive',
  NONE: 'not assessed',
  NOT_READ: 'not read',
};

/** At most this many related cases show as rows (the triage read resolves at most five). */
export const RELATED_ROWS_MAX = 5;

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

/** The mix class of a row: its verdict, "not assessed", or "not read" for an id the read never resolved. */
export function mixKey(item: Pick<RelatedItem, 'verdict' | 'read'>): MixKey {
  if (!item.read) return 'NOT_READ';
  const verdict = item.verdict;
  if (verdict === 'TRUE_POSITIVE' || verdict === 'FALSE_POSITIVE' || verdict === 'NEEDS_HUMAN') return verdict;
  return 'NONE';
}

/**
 * Every related case: the triage read's (correlation linked first, then the same entity),
 * then any correlation-linked id the read did not resolve, never the case itself and never
 * one twice. The Summary shows the first {@link RELATED_ROWS_MAX}; Evidence's Related cases
 * lists them all.
 */
export function relatedItems(c: Case, related: readonly TriageRelatedCase[] | null | undefined): RelatedItem[] {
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
      read: true,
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
      read: false,
    });
  }
  return items;
}

/** The Related reading: {@link relatedItems}, the first five as rows and the verdict mix. */
export function relatedReading(c: Case, related: readonly TriageRelatedCase[] | null | undefined): RelatedReading {
  const items = relatedItems(c, related);
  const counts = new Map<MixKey, number>();
  for (const item of items) counts.set(mixKey(item), (counts.get(mixKey(item)) ?? 0) + 1);
  const mix = MIX_ORDER.filter((k) => counts.get(k)).map((key) => ({ key, words: MIX_WORDS[key], count: counts.get(key) ?? 0 }));
  const total = items.length;
  const shown = items.slice(0, RELATED_ROWS_MAX);
  const more = total - shown.length;
  const name = total
    ? `${total} related case${total === 1 ? '' : 's'}: ${mix.map((m) => `${m.count} ${m.words}`).join(', ')}.${
        more ? ` ${shown.length} listed; ${more} more on Evidence.` : ''
      }`
    : 'No related case.';
  return { items: shown, more, total, mix, name };
}

/** The verdict mix draws as a bar from this many related cases; fewer draw one dot per case. */
export const MIX_BAR_AT = 4;

/** "IP ", "user ": an entity type before its value (an acronym stays as it is). */
function typeWord(type: string | null | undefined): string {
  const raw = String(type || '').trim();
  if (!raw) return '';
  const label = entityTypeLabel(raw);
  return `${label === label.toUpperCase() ? label : label.toLowerCase()} `;
}

/** A value of a campaign's label is cut past this many characters. */
const LABEL_VALUE_MAX = 40;

/**
 * A campaign's label: its name, else a label made from what ties it together ("Campaign of
 * 2 cases: user vpatel, T1566 and T1078"), else its id. Never empty, so the campaign is
 * never an unnamed control. The entity value is UNTRUSTED text the caller renders as a
 * text node (#9); technique ids are checked against the id grammar.
 */
export function campaignLabel(campaign: Pick<Campaign, 'id' | 'name' | 'case_count' | 'entities' | 'mitre'>): string {
  const name = (campaign.name || '').trim();
  if (name) return name;
  const count = typeof campaign.case_count === 'number' && campaign.case_count > 0 ? campaign.case_count : 0;
  const entity = (campaign.entities ?? []).find((e) => e && typeof e.value === 'string' && e.value.trim());
  const entityWords = entity
    ? `${typeWord(entity.entity_type)}${entity.value.trim().slice(0, LABEL_VALUE_MAX)}`
    : '';
  const techniques = (campaign.mitre ?? []).filter((t) => typeof t === 'string' && /^T\d{4}(\.\d{3})?$/.test(t)).slice(0, 2);
  const ties = [entityWords, techniques.join(' and ')].filter(Boolean).join(', ');
  if (count || ties) return `Campaign${count ? ` of ${count.toLocaleString('en-US')} case${count === 1 ? '' : 's'}` : ''}${ties ? `: ${ties}` : ''}`;
  return (campaign.id || '').trim() || 'Campaign';
}
