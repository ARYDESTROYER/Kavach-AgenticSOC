/**
 * The Attack chain's pure reading (Round 18, the visual case Summary): the case's MITRE
 * ATT&CK techniques (the triage read, bundled corpus only) placed on the tactics in
 * kill-chain order (`@/lib/attack-tactics`).
 *
 * The reading counts TECHNIQUES, never tactics (the design review's blocker): ATT&CK files
 * one technique under several tactics (T1078 Valid Accounts sits under Initial Access,
 * Persistence, Privilege Escalation and Stealth), and four lit tactics from one technique
 * would read as a progression the case never showed. So each technique is drawn ONCE, at
 * its home tactic (the first of its tactics in kill-chain order), with "+3 tactics" in
 * muted words; on the position strip its other tactics are marked "also listed" and one
 * bracket spans them. Arrows join only different home tactics, never the tactics of one
 * technique.
 *
 * Up to three techniques draw as compact chips over a 15-tick position strip; the full
 * 15-column strip draws only from four techniques under three or more tactics, in a module
 * wide enough to hold it (critique 6.5: a strip with one lit cell reads as empty).
 * Technique and tactic words are the curated corpus's (trusted) and are still rendered as
 * text nodes (#9). Read only (#3).
 */
import { ATTACK_TACTICS, canonicalTactic, tacticRank } from '@/lib/attack-tactics';

import type { TriageMitre } from '../triageReads';
import type { AttackChainForm } from './model';

/** One technique as the chain draws it: once, at its home tactic. */
export interface ChainTechnique {
  id: string;
  name: string;
  /** Its tactics in kill-chain order (canonical spelling). */
  tactics: string[];
  /** The first of them in kill-chain order (where it is drawn), or empty when none. */
  home: string;
}

/** The techniques drawn at one home tactic (a chip of the compact form). */
export interface ChainGroup {
  /** The home tactic, or empty for techniques that name no tactic. */
  tactic: string;
  techniques: ChainTechnique[];
}

/** One tactic of the strip: home to a technique, only also listed, or not named. */
export interface ChainCell {
  tactic: string;
  state: 'home' | 'also' | 'none';
  /** The techniques drawn here (home only). */
  techniques: ChainTechnique[];
  /** The techniques that are also listed here (their home is elsewhere). */
  also: ChainTechnique[];
}

/** A bracket over the strip: one technique's tactics, from its first cell to its last. */
export interface ChainSpan {
  id: string;
  /** Cell indexes, inclusive. */
  from: number;
  to: number;
}

export interface ChainReading {
  form: AttackChainForm;
  /** The techniques in kill-chain order of their home tactic. */
  techniques: ChainTechnique[];
  /** The compact form's chips: one per home tactic, in kill-chain order. */
  groups: ChainGroup[];
  /** The strip's cells: the fifteen current tactics, plus any other named tactic, in order. */
  cells: ChainCell[];
  /** One bracket per technique listed under two or more tactics. */
  spans: ChainSpan[];
  /** How many distinct tactics the techniques are listed under. */
  tacticCount: number;
  /** Techniques the triage read did not carry (Threat context lists them). */
  more: number;
  /** "1 technique, listed under 4 tactics", "2 techniques". */
  caption: string;
  /** The graphic's accessible name: the whole reading. */
  name: string;
}

/** The full strip draws from this many techniques (and three tactics); fewer stay compact. */
export const FULL_STRIP_AT = 4;

function plural(n: number, word: string): string {
  return `${n.toLocaleString('en-US')} ${word}${n === 1 ? '' : 's'}`;
}

/** "A", "A and B", "A, B and C". */
function andList(items: readonly string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/** The chain's caption: techniques first, and how many tactics they are listed under. */
export function chainCaption(techniques: number, tactics: number): string {
  if (!techniques) return '';
  const head = plural(techniques, 'technique');
  return tactics > 0 && tactics !== techniques ? `${head}, listed under ${plural(tactics, 'tactic')}` : head;
}

/** The Attack chain reading, or a `none` form when the case maps no technique. */
export function chainReading(mitre: TriageMitre | null | undefined): ChainReading {
  const techniques: ChainTechnique[] = [];
  const seen = new Set<string>();
  for (const t of mitre?.techniques ?? []) {
    if (!t?.id || seen.has(t.id)) continue;
    seen.add(t.id);
    const tactics = Array.from(new Set(t.tactics.map(canonicalTactic).filter(Boolean))).sort(
      (a, b) => tacticRank(a) - tacticRank(b) || a.localeCompare(b),
    );
    techniques.push({ id: t.id, name: t.name, tactics, home: tactics[0] ?? '' });
  }
  // Kill-chain order of the home tactic; a technique without one goes last.
  techniques.sort(
    (a, b) =>
      Number(!a.home) - Number(!b.home) ||
      tacticRank(a.home) - tacticRank(b.home) ||
      a.home.localeCompare(b.home) ||
      a.id.localeCompare(b.id),
  );

  const groups: ChainGroup[] = [];
  for (const t of techniques) {
    const last = groups[groups.length - 1];
    if (last && last.tactic === t.home) last.techniques.push(t);
    else groups.push({ tactic: t.home, techniques: [t] });
  }

  const named = new Set(techniques.flatMap((t) => t.tactics));
  const extra = [...named].filter((tactic) => !ATTACK_TACTICS.includes(tactic));
  const order = [...ATTACK_TACTICS, ...extra].sort((a, b) => tacticRank(a) - tacticRank(b) || a.localeCompare(b));
  const cells: ChainCell[] = order.map((tactic) => {
    const home = techniques.filter((t) => t.home === tactic);
    const also = techniques.filter((t) => t.home !== tactic && t.tactics.includes(tactic));
    return { tactic, state: home.length ? 'home' : also.length ? 'also' : 'none', techniques: home, also };
  });
  const spans: ChainSpan[] = techniques
    .filter((t) => t.tactics.length > 1)
    .map((t) => {
      const idx = t.tactics.map((tactic) => order.indexOf(tactic)).filter((i) => i >= 0);
      return { id: t.id, from: Math.min(...idx), to: Math.max(...idx) };
    });

  const tacticCount = named.size;
  const more = mitre ? Math.max(0, mitre.total - techniques.length) : 0;
  const form: AttackChainForm = !techniques.length
    ? 'none'
    : techniques.length >= FULL_STRIP_AT && tacticCount >= 3
      ? 'full'
      : 'compact';
  const caption = chainCaption(techniques.length, tacticCount);
  const moreWords = more ? ` ${plural(more, 'more technique')} in Threat context.` : '';
  const name = techniques.length
    ? `Attack chain: ${caption}. ${techniques
        .map((t) => {
          const label = `${t.id}${t.name ? ` ${t.name}` : ''}`;
          if (!t.home) return `${label}, no tactic listed.`;
          const others = t.tactics.slice(1);
          return `${label}, under ${t.home}${others.length ? `, also listed under ${andList(others)}` : ''}.`;
        })
        .join(' ')}${moreWords}`
    : 'Attack chain: no technique mapped.';
  return { form, techniques, groups, cells, spans, tacticCount, more, caption, name };
}
