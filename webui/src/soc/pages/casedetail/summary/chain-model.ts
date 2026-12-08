/**
 * The Attack chain's pure reading (Round 18, the visual case Summary): the case's MITRE
 * ATT&CK techniques (the triage read, bundled corpus only) placed on the tactics in
 * kill-chain order (`@/lib/attack-tactics`).
 *
 * One or two lit tactics draw as compact connected chips over a 15-tick position strip; the
 * full 15-cell strip draws only when three or more are lit (critique 6.5: a strip with one
 * lit cell reads as empty). Technique and tactic words are the curated corpus's (trusted)
 * and are still rendered as text nodes (#9). Read only (#3).
 */
import { ATTACK_TACTICS, canonicalTactic, tacticRank } from '@/lib/attack-tactics';

import type { TriageMitre, TriageTechnique } from '../triageReads';
import type { AttackChainForm } from './model';

export interface LitTactic {
  tactic: string;
  techniques: TriageTechnique[];
}

export interface ChainReading {
  form: AttackChainForm;
  /** Lit tactics in kill-chain order. */
  lit: LitTactic[];
  /** The strip's cells: the fifteen current tactics, plus any other lit tactic in order. */
  cells: Array<{ tactic: string; lit: LitTactic | null }>;
  /** Techniques the triage read did not carry (Threat context lists them). */
  more: number;
  /** The strip's accessible name: the whole reading. */
  name: string;
}

/** Three or more lit tactics draw the full strip. */
export const FULL_STRIP_AT = 3;

/** The Attack chain reading, or a `none` form when the case maps no technique. */
export function chainReading(mitre: TriageMitre | null | undefined): ChainReading {
  const byTactic = new Map<string, LitTactic>();
  for (const technique of mitre?.techniques ?? []) {
    for (const raw of technique.tactics) {
      const tactic = canonicalTactic(raw);
      if (!tactic) continue;
      const entry = byTactic.get(tactic) ?? { tactic, techniques: [] };
      if (!entry.techniques.some((t) => t.id === technique.id)) entry.techniques.push(technique);
      byTactic.set(tactic, entry);
    }
  }
  const lit = [...byTactic.values()].sort((a, b) => tacticRank(a.tactic) - tacticRank(b.tactic) || a.tactic.localeCompare(b.tactic));
  const more = mitre ? Math.max(0, mitre.total - mitre.techniques.length) : 0;
  const extra = lit.filter((l) => !ATTACK_TACTICS.includes(l.tactic)).map((l) => l.tactic);
  const order = [...ATTACK_TACTICS, ...extra].sort((a, b) => tacticRank(a) - tacticRank(b) || a.localeCompare(b));
  const cells = order.map((tactic) => ({ tactic, lit: byTactic.get(tactic) ?? null }));
  const techniques = mitre?.techniques ?? [];
  const form: AttackChainForm = !lit.length ? 'none' : lit.length >= FULL_STRIP_AT ? 'full' : 'compact';
  const name = lit.length
    ? `Attack chain: ${lit.length} of ${order.length} ATT&CK tactics: ${lit
        .map((l) => `${l.tactic} (${l.techniques.map((t) => t.id).join(', ')})`)
        .join(', ')}.${more ? ` ${more} more technique${more === 1 ? '' : 's'} in Threat context.` : ''}`
    : techniques.length
      ? 'Attack chain: the techniques name no tactic.'
      : 'Attack chain: no technique mapped.';
  return { form, lit, cells, more, name };
}
