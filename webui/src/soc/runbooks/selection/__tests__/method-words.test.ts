/**
 * The selection kit's words (Round 21, R21-RBS SPEC section 9, SIGNOFF W2): each sentence by
 * key, the RBS-D24 guidance sentence word for word, and no sentence that says choosing a
 * runbook leaves the verdict alone. No dash, no retired word, sentence case.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import * as caseLine from '../case-line';
import * as config from '../config';
import * as words from '../method-words';
import { AI, PEOPLE_ONLY, SCORED, SIMILAR, record } from './fixtures';

/** Every string the module exports or builds, for the sweep checks. */
function everySentence(): string[] {
  const out: string[] = [];
  const add = (value: unknown) => {
    if (typeof value === 'string') out.push(value);
    else if (Array.isArray(value)) value.forEach(add);
    else if (value && typeof value === 'object') Object.values(value).forEach(add);
  };
  for (const value of [...Object.values(words), ...Object.values(caseLine), ...Object.values(config)]) add(value);
  for (const m of words.SELECTION_METHODS) {
    out.push(words.cardDescription(m, 3), words.methodLine(m), words.howItWorksHeading(m), words.trialMethodLine(m));
    out.push(words.trialStartMethodLine(m), words.confirmLead('rules', m), words.confirmCancel(m), words.decidedByCodeLine(m));
    out.push(words.aiFailureLine('timeout', m), words.aiFailureLine('mystery', m));
  }
  out.push(words.confirmHiddenLine(2, 1), words.confirmHiddenLine(1, 0), words.confirmHiddenLine(3, 0));
  out.push(words.guidanceLine(true, null), words.guidanceLine(false, 'x', 'Phishing'), words.guidanceLine(false, null), words.guidanceLine(null, null));
  out.push(words.compareModelCalls(3, 0.5, true), words.compareModelCalls(3, null, false), caseLine.peopleOnlyInputDetail('Rule r'));
  return out;
}

describe('method words', () => {
  it('names the four methods, Rules first, and holds Similar description back in this release', () => {
    expect(words.SELECTION_METHODS).toEqual(['rules', 'scored', 'similar', 'ai_shortlist']);
    expect(words.SELECTION_METHODS.map((m) => words.METHOD_LABEL[m])).toEqual([
      'Rules',
      'Weighted score',
      'Similar description',
      'AI picks from a shortlist',
    ]);
    expect(config.SELECTION_METHODS_AVAILABLE_FALLBACK).toEqual(['rules', 'scored', 'ai_shortlist']);
    // The editor's copy of the list (review RBS-X6) stays the same as the Settings one.
    expect(words.METHODS_OFFERED).toEqual(config.SELECTION_METHODS_AVAILABLE_FALLBACK);
    expect(words.asMethod('nonsense')).toBe('rules');
    expect(words.methodLabel('scored')).toBe('Weighted score');
  });

  // SIGNOFF I104: the Console's own list is the backend's, read from its source, so a release
  // that changes one without the other fails here.
  it('offers the methods the backend offers, in the same order (SIGNOFF I104)', () => {
    const source = readFileSync(path.resolve(process.cwd(), '..', 'backend', 'app', 'config.py'), 'utf8');
    const match = source.match(/^RUNBOOK_SELECTION_AVAILABLE_MODES: tuple\[str, \.\.\.\] = \(([^)]*)\)$/m);
    expect(match, 'RUNBOOK_SELECTION_AVAILABLE_MODES in backend/app/config.py').not.toBeNull();
    const backend = [...(match as RegExpMatchArray)[1].matchAll(/"([a-z_]+)"/g)].map((m) => m[1]);
    expect(backend).toEqual(['rules', 'scored', 'ai_shortlist']);
    expect(config.SELECTION_METHODS_AVAILABLE_FALLBACK).toEqual(backend);
    expect(words.METHODS_OFFERED).toEqual(backend);
  });

  // SIGNOFF I104: one reason per method a server may hold back, each true of that method.
  it('gives each method its own reason for being held back, Similar description the margin', () => {
    expect(words.UNAVAILABLE_LABEL).toBe('Not available in this release');
    expect(words.unavailableReason('similar')).toBe(
      'In testing before release it chose better than Rules, but not by the margin set before testing, so it is held back. Compare methods still shows what it would choose.',
    );
    for (const method of ['scored', 'ai_shortlist'] as const) {
      expect(words.unavailableReason(method)).toBe(
        'In testing before release it did not pass every quality check, so it is held back. Compare methods still shows what it would choose.',
      );
    }
    expect(words.unavailableReason('rules')).toBeNull();
    expect(Object.keys(words.UNAVAILABLE_REASON).sort()).toEqual(['ai_shortlist', 'scored', 'similar']);
    // No reason says a method misled the investigator: since I104 G1 leaves out the pick Rules
    // makes too, and Similar description is held back by its margin alone.
    for (const reason of Object.values(words.UNAVAILABLE_REASON)) expect(reason).not.toMatch(/misled/);
  });

  it('pins the guidance sentence word for word (RBS-D24)', () => {
    expect(words.GUIDANCE_SENTENCE).toBe(
      'A runbook that guides the agent can change what it concludes. A runbook never closes or escalates a case: code decides that against your auto-close policy.',
    );
  });

  it('says the Settings sentences of 9.1', () => {
    expect(config.GROUP_CAPTION.rules).toBe(
      'Runbooks are chosen by their Applies when conditions, the same way every time. Each case says why its runbook was chosen.',
    );
    expect(config.GROUP_CAPTION.ai_shortlist).toBe(
      'Code shortlists runbooks and, on close calls, the AI picks one. Each case says why its runbook was chosen.',
    );
    expect(words.CONTROL_LABEL).toBe('How a runbook is chosen');
    expect(words.CONTROL_HELP).toBe(
      'Applies to new investigations and new attachments. Runs already on a case keep the reason they were attached.',
    );
    // SIGNOFF I4: the trial-ending sentence follows only while another method can be chosen;
    // beside a server that offers Rules alone the one line replaces it and the Demo notice.
    expect(words.CONTROL_HELP_TRIALS).toBe('Saving a different method ends running runbook trials.');
    expect(words.ONLY_METHOD_LINE).toBe(
      'Rules is the only method that can be chosen, and Compare methods shows what the others would choose.',
    );
    expect(words.SHARED_LINE).toBe(
      'Every method chooses among Published runbooks only. A choice that is not confident is attached for people only and never guides the agent.',
    );
    expect(words.cardDescription('ai_shortlist', 4)).toMatch(/^Code shortlists up to 4 runbooks; on close calls the AI picks one or none\./);
    // The evidence rules of the Round 21 retune: words alone never choose a runbook.
    expect(words.cardDescription('similar')).toMatch(/of each runbook a rule or a technique points to\./);
    expect(words.HOW_IT_WORKS.similar).toMatch(/so words alone never choose a runbook\./);
    expect(words.HOW_IT_WORKS.similar).toMatch(/the weighted score decides\./);
    expect(words.HOW_IT_WORKS.ai_shortlist).toMatch(/^Code ranks the runbooks that a rule, a technique or a shared tactic points to,/);
    expect(words.otherMethodWhy('similar', record({ method: 'similar', posture: 'fallback', bar: 2.5 }), {
      title: '', needsAi: false,
    })).toBe('No runbook a rule or a technique points to reached 2.50.');
    expect(words.CARD_CHIPS.scored).toEqual(['No model call', 'Same answer every time', 'Shows each factor']);
    expect(words.CARD_CHIPS.ai_shortlist).toEqual(['A model call on close calls', 'In the daily AI budget']);
    expect(words.FIELD_MIN_SCORE.label).toBe('Least score to guide the agent');
    expect(words.FIELD_SIMILAR_MARGIN.help).toBe('How far ahead of the next runbook the best one must be to guide the agent. Default 40%.');
    expect(words.COMPARE_ROW.disabledHint).toBe('Comparing needs permission to read runbooks and cases.');
  });

  it('says the Demo choice lasts for the Demo session and changes nothing stored (SIGNOFF W2)', () => {
    expect(words.DEMO_NOTICE).toMatch(/lasts for this Demo session and changes nothing stored/);
    expect(words.DEMO_NOTICE).not.toMatch(/after you leave Demo mode/);
  });

  it('says the confirm sentences of 9.2', () => {
    expect(words.CONFIRM_TITLE).toBe('Change how runbooks are chosen?');
    expect(words.confirmLead('rules', 'scored')).toBe(
      'From Rules to Weighted score. Running runbook trials end when you save, because a trial compares runbooks chosen one way. Each keeps its reading so far, and the person who started it is told:',
    );
    expect(words.confirmTrialLine('Phishing', 3)).toBe('Phishing, version 3');
    expect(words.confirmHiddenLine(2, 1)).toBe('and 2 more you cannot open');
    expect(words.CONFIRM_UNREADABLE).toBe('Running runbook trials, if there are any, end when you save.');
    expect(words.confirmCancel('rules')).toBe('Keep Rules');
    expect(words.CONFIRM_ACTION).toBe('Change method');
  });

  it('says the Why this runbook sentences of 9.3', () => {
    expect(words.methodLine('scored')).toBe('Chosen by Weighted score.');
    expect(words.methodLine('ai_shortlist')).toBe('Chosen by the AI from a shortlist.');
    expect(words.decidedByCodeLine('scored')).toBe(
      'Chosen by Weighted score. AI picks from a shortlist did not need the AI here: code was confident.',
    );
    expect(words.postureLine('guides_agent')).toBe('Attached automatically: a confident choice.');
    expect(words.postureLine('people_only')).toBe(
      'Attached for people only: the choice was not confident, so it is a checklist for people and never guidance for the agent.',
    );
    expect(words.postureLine('fallback')).toBeNull();
    expect(words.guidanceLine(true, 'x')).toBe('The investigation was guided by this runbook.');
    expect(words.guidanceLine(false, 'phishing', 'Phishing')).toBe('The investigation was guided by Phishing, not this runbook.');
    expect(words.guidanceLine(false, 'phishing')).toBe('The investigation was guided by phishing, not this runbook.');
    expect(words.guidanceLine(false, null)).toBe('The investigation was not given a runbook.');
    expect(words.guidanceLine(null, null)).toBe('This case does not record which runbook guided its investigation.');
    // Plain lines show two decimals, half up (review RBS-X15); four when two would misstate
    // the comparison with the bar.
    expect(words.scoredSummary(0.505, 0.4)).toBe('Score 0.51 against a bar of 0.40.');
    expect(words.scoredSummary(1.0375, 0.4)).toBe('Score 1.04 against a bar of 0.40.');
    expect(words.scoredSummary(0.3995, 0.4)).toBe('Score 0.3995 against a bar of 0.40.');
    expect(words.plainScore(0.4)).toBe('0.40');
    expect(words.similarSummary(6.4, 2.1)).toBe('6.40 against 2.10 for the next runbook.');
    // No runner-up is never read as a runbook that scored 0 (review RBS-X19).
    expect(words.similarSummary(1.71, null)).toBe('1.71; no other runbook came close.');
    expect(words.aiChoiceLine('Phishing', 'high')).toBe('AI choice: Phishing, high confidence.');
    expect(words.aiFailureLine('budget', 'scored')).toBe('The AI could not answer (the AI budget for today is used up), so Weighted score chose.');
    expect(words.aiFailureLine('parse', 'rules')).toBe('The AI could not answer (its answer could not be read), so Rules chose.');
    expect(words.START_ANOTHER).toBe('Wrong runbook? Start another runbook.');
  });

  it('labels each factor (9.3)', () => {
    expect(words.factorLabel({ name: 'rule', value: 'ssh_auth_failed', origin: null })).toBe('Rule ssh_auth_failed');
    expect(words.factorLabel({ name: 'technique', value: 'T1110', origin: 'source' })).toBe('Technique T1110, reported by the source');
    expect(words.factorLabel({ name: 'technique', value: 'T1110', origin: 'model' })).toBe('Technique T1110, from the investigation');
    expect(words.factorLabel({ name: 'technique', value: 'T1110', origin: 'operator' })).toBe(
      'Technique T1110, declared in Detection & Rules',
    );
    expect(words.factorLabel({ name: 'technique_family', value: 'T1110', origin: null })).toBe('Same technique family as T1110');
    expect(words.factorLabel({ name: 'severity', value: 'high', origin: null })).toBe('Severity high or higher');
    expect(words.factorLabel({ name: 'applies_when', value: null, origin: null })).toBe('Applies when matched');
  });

  it('words the strip, the Summary chip, Start runbook and Performance (9.8)', () => {
    expect(caseLine.stripLine(record())).toBe('Matched automatically');
    expect(caseLine.stripLine(SCORED)).toBe('Chosen by Weighted score');
    expect(caseLine.stripLine(SIMILAR)).toBe('Chosen by Similar description');
    expect(caseLine.stripLine(AI)).toBe('Chosen by the AI from a shortlist');
    expect(caseLine.stripLine({ ...AI, decided_by: 'scored' })).toBe('Chosen by Weighted score');
    expect(caseLine.stripLine(PEOPLE_ONLY)).toBe('Attached for people only');
    expect(caseLine.summaryChip(record())).toBeNull();
    expect(caseLine.summaryChip(null)).toBeNull();
    expect(caseLine.summaryChip(SCORED)).toBe('Weighted score');
    expect(caseLine.summaryChip(AI)).toBe('AI picks');
    expect(caseLine.summaryChip(PEOPLE_ONLY)).toBe('For people only');
    expect(words.bestMatchLine(SCORED)).toBe('Best match by Weighted score · score 0.51');
    expect(words.bestMatchLine(PEOPLE_ONLY)).toBe('Best match by Weighted score · score 0.25, for people only');
    expect(words.bestMatchLine(SIMILAR)).toBe('Best match by Similar description');
    expect(words.peopleOnlyCount(3)).toBe('3 for people only');
  });

  it('says the Compare, preview, editor and trial sentences (9.4 to 9.7)', () => {
    expect(words.compareColumns('rules')).toEqual([
      'Method',
      'Guides the agent',
      'For people only',
      'Generic incident or none',
      'Same as Rules',
      'Model calls',
    ]);
    expect(words.compareModelCalls(18, 0.0123, false)).toBe('18 close calls would ask the AI, about $0.01');
    expect(words.compareModelCalls(18, 0.0042, true)).toBe('18 close calls would ask the AI, about $0.0042 simulated');
    expect(words.compareModelCalls(18, null, false)).toBe('18 close calls would ask the AI');
    // One close call reads in the singular (review RBS-X13).
    expect(words.compareModelCalls(1, null, false)).toBe('1 close call would ask the AI');
    expect(words.compareModelCalls(1, 0.002, true)).toBe('1 close call would ask the AI, about $0.0020 simulated');
    expect(words.compareCell({ title: 'Phishing', posture: 'people_only' })).toBe('Phishing, for people only');
    expect(words.compareCell({ title: '', posture: 'none', needs_ai: true })).toBe('Close call');
    expect(words.closeCallsLine(4)).toBe('Close calls: 4');
    expect(words.AI_PREVIEW_NOTE).toBe('AI picks from a shortlist is previewed without the AI: close calls are counted, not decided.');
    expect(words.WARNINGS_HEADING).toBe('Worth checking');
    expect(words.RULES_PATTERN_HINT).toMatch(/^Start a value with pattern: to match rule names/);
    expect(words.trialMethodLine('scored')).toBe('Cases are matched by Weighted score, the selection method when the trial started.');
    expect(words.trialStartMethodLine('scored')).toBe('Cases are counted with the selection method in force, Weighted score.');
  });

  it('keeps the case words and the Settings view in step with the kit (zero entry bytes split them)', () => {
    // case-line.ts and config.ts import nothing from the kit so the kit stays in lazy chunks;
    // their copies of the method names and labels must match it.
    expect(caseLine.CASE_METHOD_CHIP).toEqual({
      scored: words.METHOD_CHIP.scored,
      similar: words.METHOD_CHIP.similar,
      ai_shortlist: words.METHOD_CHIP.ai_shortlist,
    });
    expect(caseLine.PEOPLE_ONLY_CHIP).toBe('For people only');
    for (const m of words.SELECTION_METHODS) {
      expect(config.GROUP_CAPTION[m]).toMatch(/Each case says why its runbook was chosen\.$/);
      expect(config.runbookSelectionConfig({ runbooks: { selection: { mode: m } } } as never, words.SELECTION_METHODS).mode).toBe(m);
    }
    expect(caseLine.stripLine({ method: 'ai_shortlist', posture: 'guides_agent', decided_by: 'rules' })).toBe('Chosen by Rules');
  });

  it('reads a selection record only when it is shaped like one', () => {
    expect(caseLine.selectionOfReason({ tier: 3, matched: [], missed: [], tie: false })).toBeNull();
    expect(caseLine.selectionOfReason(null)).toBeNull();
    expect(caseLine.selectionOfReason({ tier: 3, selection: { method: 'scored' } })).toBeNull();
    expect(caseLine.selectionOfReason({ tier: 3, selection: SCORED })).toBe(SCORED);
  });

  it('never says choosing a runbook leaves the verdict alone, and keeps the copy rules', () => {
    const all = everySentence();
    expect(all.length).toBeGreaterThan(100);
    for (const text of all) {
      expect(text, text).not.toMatch(/never changes the verdict|does not change the verdict|leaves the verdict/i);
      expect(text, text).not.toMatch(/[\u2013\u2014]/);
      expect(text, text).not.toMatch(/playbook/i);
    }
  });
});
