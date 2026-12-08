/**
 * The Enterprise ATT&CK tactics in kill-chain order (Round 18: moved here from the MITRE
 * dashboard widget so the case Summary's Attack chain reads the same order without
 * importing the dashboard chunk).
 *
 * `ATTACK_TACTIC_ORDER` is the matrix's own column order with "Defense Evasion" where
 * older corpora still name it, before its split into Stealth and Defense Impairment.
 * `ATTACK_TACTICS` is the current fifteen, the cells of the Summary's strip. Tactic names
 * come from the bundled curated corpus (trusted), and are still rendered as text nodes.
 *
 * Pure data and helpers, no React: tests and the dashboard import it without a DOM.
 */

export const ATTACK_TACTIC_ORDER: readonly string[] = [
  'Reconnaissance',
  'Resource Development',
  'Initial Access',
  'Execution',
  'Persistence',
  'Privilege Escalation',
  'Defense Evasion',
  'Stealth',
  'Defense Impairment',
  'Credential Access',
  'Discovery',
  'Lateral Movement',
  'Collection',
  'Command and Control',
  'Exfiltration',
  'Impact',
];

/** The fifteen current tactics (the order above without the retired "Defense Evasion"). */
export const ATTACK_TACTICS: readonly string[] = ATTACK_TACTIC_ORDER.filter((t) => t !== 'Defense Evasion');

/** A short label for a narrow cell ("Priv Esc", "C2"); the full name stays the cell's name. */
export const ATTACK_TACTIC_SHORT: Readonly<Record<string, string>> = {
  Reconnaissance: 'Recon',
  'Resource Development': 'Resource Dev',
  'Initial Access': 'Initial Access',
  Execution: 'Execution',
  Persistence: 'Persistence',
  'Privilege Escalation': 'Priv Esc',
  'Defense Evasion': 'Def Evasion',
  Stealth: 'Stealth',
  'Defense Impairment': 'Def Impairment',
  'Credential Access': 'Cred Access',
  Discovery: 'Discovery',
  'Lateral Movement': 'Lateral Move',
  Collection: 'Collection',
  'Command and Control': 'C2',
  Exfiltration: 'Exfiltration',
  Impact: 'Impact',
};

const TACTIC_RANK = new Map(ATTACK_TACTIC_ORDER.map((t, i) => [t.toLowerCase(), i]));

/** A tactic's place in kill-chain order; a tactic not listed sorts after these. */
export function tacticRank(tactic: string): number {
  return TACTIC_RANK.get(tactic.trim().toLowerCase()) ?? ATTACK_TACTIC_ORDER.length;
}

/** The canonical spelling of a known tactic (case-insensitive), or the trimmed input. */
export function canonicalTactic(tactic: string): string {
  const rank = TACTIC_RANK.get(tactic.trim().toLowerCase());
  return rank === undefined ? tactic.trim() : ATTACK_TACTIC_ORDER[rank];
}
