/**
 * Plain words for case activity rows (Round 14, SPEC §4.9.4, ui-audit CM4 and X11).
 *
 * Each shape below is the exact text a backend writer records (the f-strings in
 * `threshold_automation.py`, `pipeline.py`, `investigator.py`, `router.py`,
 * `formatter.py` and the feedback route). The timeline shows a sentence and keeps the
 * recorded text for Details; anything unknown is shown unchanged.
 */
import { describe, expect, it } from 'vitest';

import {
  activityActorLabel,
  activityKindLabel,
  activityText,
  decisionRecordSentence,
  decisionWords,
  notifyDelivery,
  triggerSentenceText,
} from '../caseActivityText';

const row = (summary: string, kind = 'decision', actor = 'case_manager') => ({ summary, kind, actor });

describe('activityText', () => {
  it('turns the automation approval payload into a sentence and keeps the record', () => {
    const summary =
      'rule=demo-seed-approval action=request_approval proposal=prop-df443f39ce124222a3c8634fcffc25af kind=automation_ack';
    const out = activityText(row(summary, 'automation', 'automation'));
    expect(out.text).toBe('Automation requested approval (rule demo-seed-approval).');
    expect(out.recorded).toBe(summary);
    expect(out.text).not.toMatch(/=|prop-/);
  });

  it.each([
    ['rule=r1 action=request_approval proposal=none', 'Automation could not request approval (rule r1).'],
    ['rule=r1 action=tag tag=phishing, vip', 'Automation tagged the case: phishing, vip (rule r1).'],
    ['rule=r1 action=tag tag=(empty)', 'Automation had no tags to add (rule r1).'],
    [
      'rule=r1 action=tag tag=a, b. Not added: "b", the case already has 50 tags.',
      'Automation tagged the case: a, b (rule r1). Not added: "b", the case already has 50 tags.',
    ],
    ['rule=r1 action=recommend recommend=Reset the password', 'Automation recommended: Reset the password (rule r1).'],
    ['rule=r1 action=recommend recommend=', 'Automation made a recommendation (rule r1).'],
    ['rule=r1 action=notify notify=automation', 'Automation sent a notification (rule r1).'],
    [
      'rule=r1 action=run_playbook attach_runbook=phishing attached=True',
      'Automation attached the runbook phishing (rule r1).',
    ],
    [
      'rule=r1 action=run_playbook attach_runbook=phishing attached=False',
      'Automation did not attach the runbook phishing (rule r1).',
    ],
    [
      'rule=r1 action=run_playbook attach_runbook=(none) attached=False',
      'Automation found no runbook to attach (rule r1).',
    ],
    ['rule=r1 action=escalate_now unknown_action=escalate_now', 'Automation ran the action escalate now (rule r1).'],
  ])('automation %s', (summary, text) => {
    const out = activityText(row(summary, 'automation', 'automation'));
    expect(out.text).toBe(text);
    expect(out.recorded).toBe(summary);
  });

  // The notify detail says whether the notification went out (`_maybe_notify` in
  // `threshold_automation.py`): no note when every channel took it, else "Not sent" or
  // "Partly sent" with the reason. Each reason below is one the backend writes, verbatim;
  // an empty result from the notification service ("no channel was due") and a dispatch
  // that failed as a whole are "Not sent" or "Partly sent" records, never note-less ones.
  describe('a notify action says whether the notification went out', () => {
    it('reads a notification that went out', () => {
      const summary = 'rule=r1 action=notify notify=automation';
      expect(activityText(row(summary, 'automation', 'automation'))).toEqual({
        text: 'Automation sent a notification (rule r1).',
        recorded: summary,
      });
      expect(notifyDelivery('notify=automation')).toEqual({ delivery: 'sent', reason: '' });
    });

    it.each([
      'no notification service is connected',
      'the notification service failed (SMTPException)',
      '1 of 1 channel failed',
      '2 of 3 channels were rate limited',
      '1 of 2 channels failed and 1 was rate limited',
      // The service sent nothing and nothing failed: notifications are off (the default),
      // no channel takes the trigger, the in-app copy is due for no one, or the send
      // repeats one inside the dedup window.
      'no channel was due (notifications are off, no channel takes this trigger, no one is addressed, or it repeated inside the dedup window)',
      // The service failed as a whole before any channel took it (its own result, `type`
      // "dispatch"); only the exception's type is recorded.
      'the notification service failed (RuntimeError)',
    ])('reads a notification that was not sent: %s', (reason) => {
      const summary = `rule=r1 action=notify notify=automation. Not sent: ${reason}.`;
      const out = activityText(row(summary, 'automation', 'automation'));
      expect(out.text).toBe(`Automation did not send a notification (rule r1). Not sent: ${reason}.`);
      expect(out.recorded).toBe(summary);
      expect(out.text).not.toMatch(/sent a notification/);
      expect(notifyDelivery(`notify=automation. Not sent: ${reason}.`)).toEqual({ delivery: 'not_sent', reason });
    });

    it.each([
      '1 of 2 channels failed',
      '1 of 3 channels was rate limited',
      '1 of 3 channels failed and 1 was rate limited',
      // The service failed as a whole after a channel took the notification.
      'the notification service failed (KeyError)',
    ])(
      'reads a notification that went to some channels: %s',
      (reason) => {
        const summary = `rule=r1 action=notify notify=case_closed. Partly sent: ${reason}.`;
        const out = activityText(row(summary, 'automation', 'automation'));
        expect(out.text).toBe(`Automation sent the notification to some channels (rule r1). Partly sent: ${reason}.`);
        expect(out.recorded).toBe(summary);
        expect(notifyDelivery(`notify=case_closed. Partly sent: ${reason}.`)).toEqual({
          delivery: 'partly_sent',
          reason,
        });
      },
    );

    it('reads the Demo record, which connects no notification service', () => {
      // Every Demo notify action carries this note (no notifier is wired on purpose).
      const out = activityText(
        row('rule=demo-notify action=notify notify=automation. Not sent: no notification service is connected.', 'automation', 'automation'),
      );
      expect(out.text).toBe(
        'Automation did not send a notification (rule demo-notify). Not sent: no notification service is connected.',
      );
    });

    it('keeps a trigger with dots and words a note with no reason', () => {
      expect(notifyDelivery('notify=team.soc. Not sent: 1 of 1 channel failed.')).toEqual({
        delivery: 'not_sent',
        reason: '1 of 1 channel failed',
      });
      expect(activityText(row('rule=r1 action=notify notify=automation. Not sent: .', 'automation', 'automation')).text).toBe(
        'Automation did not send a notification (rule r1).',
      );
      // A trigger that only contains the words, with no note after it, is a send.
      expect(notifyDelivery('notify=Not sent')).toEqual({ delivery: 'sent', reason: '' });
      expect(notifyDelivery(undefined)).toEqual({ delivery: 'sent', reason: '' });
    });
  });

  it("words a person's status change and keeps the recorded text under Details (WP16)", () => {
    const summary = 'action=hold status escalated→on_hold disposition=none reason=Waiting for the owner to confirm';
    expect(activityText(row(summary, 'status', 'aryan'))).toEqual({
      text: 'Put the case on hold. The status went from escalated to on hold. Reason: Waiting for the owner to confirm.',
      recorded: summary,
    });
    // The classification made in this action, and the arrow written as two characters.
    expect(
      activityText(row('action=close status open->closed disposition=false_positive classified=false_positive', 'status', 'aryan')).text,
    ).toBe('Closed the case. The status went from open to closed. Classified as false positive.');
    // A disposition set without a classification; an unchanged status; an unknown start.
    expect(activityText(row('action=set_disposition status closed→closed disposition=true_positive', 'status', 'x')).text).toBe(
      'Set the disposition. The status stays closed. Disposition: true positive.',
    );
    expect(activityText(row('action=acknowledge status ?→investigating disposition=none', 'status', 'x')).text).toBe(
      'Acknowledged the case. The status is now investigating.',
    );
    // A reason with words that look like fields stays the person's text.
    expect(activityText(row('action=escalate status open→escalated disposition=none reason=status a=b', 'status', 'x')).text).toBe(
      'Escalated the case. The status went from open to escalated. Reason: status a=b.',
    );
    // Never the raw key=value text.
    expect(activityText(row(summary, 'status', 'aryan')).text).not.toMatch(/action=|disposition=|→/);
  });

  it('names a drafted proposal by what approving it does', () => {
    expect(
      activityText(row('automation drafted automation_ack proposal prop-9ac06f (rule=demo-seed-approval)', 'proposal', 'automation'))
        .text,
    ).toBe('Automation drafted a review proposal for approval (rule demo-seed-approval).');
    expect(activityText(row('automation drafted suppression proposal prop-1 (rule=r2)', 'proposal')).text).toBe(
      'Automation drafted a suppression proposal for approval (rule r2).',
    );
  });

  it('reads the deterministic decision row: who closed it, the verdict, the confidence, the risk and the gate', () => {
    expect(
      activityText(
        row(
          'verdict=FALSE_POSITIVE status=closed decision_by=agent risk=7.41 cost=0.024474 confidence=0.97 auto_close_gate=cleared',
        ),
      ).text,
    ).toBe('Closed by the AI agent: false positive at 97% confidence, risk 7.41. It met the auto-close bar.');
    expect(
      activityText(
        row(
          'verdict=TRUE_POSITIVE status=escalated decision_by=system risk=62.0 cost=0.026907 confidence=0.9 auto_close_gate=class_disabled',
        ),
      ).text,
    ).toBe('Escalated by the system: true positive at 90% confidence, risk 62.0. Auto-close is off for this verdict.');
    expect(
      activityText(
        row(
          'verdict=NEEDS_HUMAN status=needs_human decision_by=None risk=40 cost=0 confidence=0.5 auto_close_gate=unrecorded',
        ),
      ).text,
    ).toBe('Sent to an analyst: needs human review at 50% confidence, risk 40.');
  });

  it('reads the investigator verdict and keeps its reasoning on its own line', () => {
    const out = activityText(
      row('verdict=FALSE_POSITIVE confidence=0.97 reasoning=Demo benign baseline: false positive.', 'verdict', 'investigator'),
    );
    expect(out.text).toBe('Verdict false positive at 97% confidence.\nDemo benign baseline: false positive.');
    expect(activityText(row('verdict=TRUE_POSITIVE confidence=0.9', 'verdict', 'investigator')).text).toBe(
      'Verdict true positive at 90% confidence.',
    );
  });

  it.each([
    ['formatted verdict FALSE_POSITIVE (confidence 0.97)', 'Formatted the verdict: false positive at 97% confidence.'],
    [
      'bucket=needs_strong_model confidence=0.0 reason=demo: investigate',
      'Triage sent the case to a full investigation. Reason: demo: investigate.',
    ],
    [
      'bucket=obviously_benign confidence=0.8 reason=health check',
      'Triage judged the case obviously benign (80% confidence). Reason: health check.',
    ],
    [
      'runbook=compromised-account v1 persona=generalist reason=matched: Matched rule 100190.',
      'Runbook compromised-account v1 selected for the generalist persona. Matched rule 100190.',
    ],
    [
      'persona selected=generalist consulted=True; runbook selected=compromised-account v1 consulted=True',
      'The generalist persona was consulted; the runbook compromised-account v1 was consulted.',
    ],
    [
      'persona selected=generalist consulted=True; runbook selected=none consulted=False',
      'The generalist persona was consulted; no runbook was selected.',
    ],
    [
      'persona=web_application runbook=web-application-attack v1',
      'Investigator prompt with the web_application persona and the runbook web-application-attack v1.',
    ],
    ['persona=generalist runbook=none', 'Investigator prompt with the generalist persona and no runbook.'],
    [
      "registered candidate risk=62.0 rules=['WEB-EXPLOIT', '100123']",
      'Registered as a candidate at risk 62.0 (rules WEB-EXPLOIT, 100123).',
    ],
    [
      "closed by analyst rule policy rules=['100190'] policies=pol-1 risk=12",
      'Closed by an analyst policy at risk 12 (rules 100190).',
    ],
    [
      'no material change; returning existing case unchanged (verdict=FALSE_POSITIVE)',
      'No material change, so the case stays as it was (false positive).',
    ],
    [
      'assessment=agree outcome=true_positive accuracy=correct',
      'Feedback recorded: agree, actual outcome true positive, accuracy correct.',
    ],
  ])('%s', (summary, text) => {
    const out = activityText(row(summary));
    expect(out.text).toBe(text);
    expect(out.recorded).toBe(summary);
  });

  it('keeps a long prompt excerpt under Details and names the step', () => {
    const excerpt = '## Investigation context (deterministic, computed in code)\n- entity: ip = <<<UNTRUSTED_LOG_DATA>>>';
    const out = activityText(row(excerpt, 'prompt', 'router'));
    expect(out.text).toBe('Prompt sent to the router.');
    expect(out.recorded).toBe(excerpt);
    expect(activityText(row('x'.repeat(300), 'prompt', '')).text).toBe('Prompt sent to the model.');
  });

  it('leaves anything it does not recognise exactly as recorded', () => {
    for (const summary of [
      // Runbook rows already written as sentences stay as they are.
      'Work started on runbook Phishing triage.',
      'Runbook Phishing triage v2 attached by an automation rule.',
      'rule=only-a-rule',
      'verdict=FALSE_POSITIVE',
      'a short prompt',
    ]) {
      expect(activityText(row(summary, 'prompt', 'router'))).toEqual({ text: summary, recorded: null });
    }
    expect(activityText(row(''))).toEqual({ text: '', recorded: null });
  });

  it('never writes an em dash or the word playbook', () => {
    const outputs = [
      'rule=r1 action=run_playbook attach_runbook=x attached=True',
      'rule=r1 action=run_playbook attach_runbook=(none) attached=False',
      'rule=r1 action=request_approval proposal=p kind=memory',
    ].map((summary) => activityText(row(summary, 'automation', 'automation')).text);
    for (const text of outputs) {
      expect(text).not.toMatch(/\u2014/);
      expect(text.toLowerCase()).not.toContain('playbook');
    }
  });
});

describe('runbook lookups and steps (runbook_runs.py)', () => {
  /**
   * Each status in the server's words (`runbook_runs.lookup_evidence_summary`, the labels
   * of `runbook_lookup.TOOL_RULES`): a row written before the server worded its summary
   * (`Lookup <tool> collected evidence (<status>).`) reads exactly as a row written today.
   */
  const LOOKUPS: Array<[tool: string, status: string, today: string]> = [
    ['log_stats', 'ok', 'Log statistics lookup collected evidence.'],
    ['log_search', 'partial', 'Log search lookup collected partial evidence.'],
    ['enrich', 'not_applicable', 'Enrichment lookup was not applicable.'],
    ['related_cases', 'empty', 'Related cases lookup found no matching records.'],
    ['campaign', 'error', 'Campaign lookup could not run.'],
    ['mitre', 'ok', 'ATT&CK technique lookup collected evidence.'],
  ];

  it.each(LOOKUPS)('reads an older %s row (%s) in the words the server writes today', (tool, status, today) => {
    const summary = `Lookup ${tool} collected evidence (${status}).`;
    const out = activityText(row(summary, 'tool_call', 'dsingh'));
    expect(out.text).toBe(today);
    // The stored text stays under Details, exactly as recorded.
    expect(out.recorded).toBe(summary);
    expect(out.text).not.toMatch(/_|\(ok\)/);
  });

  it.each(LOOKUPS)("shows today's %s row (%s) as written, with nothing under Details", (_tool, _status, today) => {
    expect(activityText(row(today, 'tool_call', 'dsingh'))).toEqual({ text: today, recorded: null });
  });

  it("keeps the reason today's server adds after the status", () => {
    for (const summary of [
      'Enrichment lookup found no matching records. No enrichment provider is set up for this kind of value.',
      'ATT&CK technique lookup found no matching records. This case has no ATT&CK technique yet.',
      'Enrichment lookup was not applicable. Enrichment is turned off in Settings.',
      'Campaign lookup could not run. Campaigns could not be read.',
    ]) {
      expect(activityText(row(summary, 'tool_call', 'system'))).toEqual({ text: summary, recorded: null });
    }
  });

  it('never claims a lookup that could not run collected evidence', () => {
    expect(activityText(row('Lookup enrich collected evidence (error).')).text).not.toMatch(/collected/);
  });

  it('leaves a lookup status it does not know as recorded', () => {
    const summary = 'Lookup enrich collected evidence (throttled).';
    expect(activityText(row(summary))).toEqual({ text: summary, recorded: null });
  });

  it('names a runbook step in words', () => {
    const out = activityText(row('Runbook step user-confirms updated.', 'runbook', 'dsingh'));
    expect(out.text).toBe('Runbook step "User confirms" updated.');
    expect(out.recorded).toBe('Runbook step user-confirms updated.');
    // An operator runbook's generated id, as rows stored before the server named titles hold it.
    expect(activityText(row('Runbook step check-2 updated.', 'runbook', 'mira')).text).toBe('Runbook step "Check 2" updated.');
  });

  /**
   * The server names the step by its title in the run's pinned version now
   * (`runbook_runs._step_update_summary`, second acceptance pass, wrb-11): the row is
   * already plain words and is shown exactly as written, a one-word title too.
   */
  it.each([
    'Runbook step "Isolate the host" marked done (note updated).',
    'Runbook step "Contain" updated.',
    'Runbook step "Check" marked not applicable.',
    'Decision recorded on runbook step "Is this lateral movement?": Benign (2 later steps marked not applicable).',
    'Action recorded on runbook step "Isolate the host" (it waits for approval).',
    'Action on runbook step "Isolate the host" waits for approval from a SOC manager.',
    'Action on runbook step "Isolate the host" approved.',
    'Log statistics lookup on runbook step "Accounts tried" collected evidence.',
    'The AI drafted a note for runbook step "Check the sign-in".',
  ])('shows the step-titled row %s as written', (summary) => {
    expect(activityText(row(summary, 'runbook', 'mira'))).toEqual({ text: summary, recorded: null });
  });

  it('reads only an id as an id: a title-like word is never rewritten', () => {
    for (const summary of ['Runbook step Contain updated.', 'Runbook step check_two! updated.']) {
      expect(activityText(row(summary, 'runbook', 'mira'))).toEqual({ text: summary, recorded: null });
    }
  });
});

/**
 * Rows a case investigated before Round 14 still carries (writers at base 1cf20a7:
 * pipeline.py actor `playbook_selector` and the procedure record, investigator.py's
 * prompt row, threshold_automation.py's `run_playbook` action). SPEC §3.1: the list shows
 * Console-authored friendly names, never the retired noun; the stored text is unchanged
 * under Details.
 */
describe('rows from before Round 14', () => {
  const visible = (out: { text: string }, actor: string, kind: string) =>
    `${activityKindLabel(kind)} ${activityActorLabel(actor)} ${out.text}`;

  it('reads the selector row and names its actor and kind', () => {
    const summary = 'playbook=brute_force_login v3 persona=identity reason=matched rule_ids∩{auth.failed}; priority=5';
    const out = activityText(row(summary, 'playbook', 'playbook_selector'));
    expect(out.text).toBe(
      'Runbook brute_force_login v3 selected for the identity persona. Its match rules matched this case.',
    );
    expect(out.recorded).toBe(summary);
    expect(activityActorLabel('playbook_selector')).toBe('Older runbook selector');
    expect(activityKindLabel('playbook')).toBe('Older runbook');
    expect(visible(out, 'playbook_selector', 'playbook').toLowerCase()).not.toContain('playbook');
  });

  it.each([
    ['playbook=none persona=generalist reason=no_playbook_matched', 'No runbook selected (persona generalist). No runbook matched this case.'],
    ['playbook=phish v1 persona=email reason=forced:phish', 'Runbook phish v1 selected for the email persona. An analyst chose it for this investigation.'],
    ['playbook=none persona=email reason=forced_missing:gone', 'No runbook selected (persona email). The runbook an analyst chose was not found.'],
    ['playbook=phish v1 persona=email reason=something new', 'Runbook phish v1 selected for the email persona.'],
  ])('reads the selector reason in words: %s', (summary, text) => {
    const out = activityText(row(summary, 'decision', 'playbook_selector'));
    expect(out.text).toBe(text);
    expect(out.recorded).toBe(summary);
    expect(out.text.toLowerCase()).not.toContain('playbook');
  });

  it('reads the investigator prompt row', () => {
    const summary = 'persona=identity playbook=brute_force_login v3';
    const out = activityText(row(summary, 'prompt', 'investigator'));
    expect(out.text).toBe('Investigator prompt with the identity persona and the runbook brute_force_login v3.');
    expect(out.recorded).toBe(summary);
    expect(activityText(row('persona=generalist playbook=none', 'prompt', 'investigator')).text).toBe(
      'Investigator prompt with the generalist persona and no runbook.',
    );
  });

  it('reads the procedure record', () => {
    const summary = 'persona selected=identity consulted=True; playbook selected=brute_force_login consulted=False';
    const out = activityText(row(summary, 'context', 'procedure_provenance'));
    expect(out.text).toBe(
      'The identity persona was consulted; the runbook brute_force_login was selected but not consulted.',
    );
    expect(out.recorded).toBe(summary);
  });

  it.each([
    ['rule=r1 action=run_playbook run_playbook=phish queued=True', 'Automation queued a new investigation with the runbook phish (rule r1).'],
    ['rule=r1 action=run_playbook run_playbook=phish queued=False', 'Automation did not queue a new investigation with the runbook phish (rule r1).'],
    ['rule=r1 action=run_playbook run_playbook=(none) queued=False', 'Automation found no runbook to use (rule r1).'],
  ])('reads the automation action that queued an investigation: %s', (summary, text) => {
    const out = activityText(row(summary, 'automation', 'run_playbook'));
    expect(out.text).toBe(text);
    expect(out.recorded).toBe(summary);
    expect(visible(out, 'run_playbook', 'automation').toLowerCase()).not.toContain('playbook');
    expect(activityActorLabel('run_playbook')).toBe('Older runbook automation');
  });
});

/**
 * Round 16 B30: the screenshot rows `routes_case_files.py` records (`file_attached file=<id>
 * type=<kind> bytes=<n>`, `file_deleted file=<id>`) read as a sentence; the recorded text
 * stays under Details and the audit summary never carries a caption or a file name.
 */
describe('screenshot rows (B30)', () => {
  const id = '1bd838e791c1b042dced58454e8c12e3';

  it('words an added screenshot with its type and size, and keeps the record', () => {
    const summary = `file_attached file=${id} type=png bytes=107`;
    const out = activityText(row(summary, 'collab', 'alice'));
    expect(out.text).toBe('Screenshot added (PNG, 107 B).');
    expect(out.recorded).toBe(summary);
    expect(activityText(row(`file_attached file=${id} type=jpeg bytes=831488`, 'collab', 'alice')).text).toBe(
      'Screenshot added (JPEG, 812 KB).',
    );
    expect(activityText(row(`file_attached file=${id} type=webp bytes=1468006`, 'collab', 'alice')).text).toBe(
      'Screenshot added (WEBP, 1.4 MB).',
    );
  });

  it('words a deleted screenshot and keeps the record', () => {
    const summary = `file_deleted file=${id}`;
    const out = activityText(row(summary, 'collab', 'alice'));
    expect(out.text).toBe('Screenshot deleted.');
    expect(out.recorded).toBe(summary);
    expect(out.text).not.toContain(id);
  });

  it('leaves a near miss unchanged', () => {
    for (const summary of [
      `file_attached file=${id} type=gif bytes=107`,
      `file_attached file=${id.slice(1)} type=png bytes=107`,
      `file_deleted file=${id} extra`,
    ]) {
      expect(activityText(row(summary, 'collab', 'alice'))).toEqual({ text: summary, recorded: null });
    }
  });
});

describe('activityKindLabel', () => {
  it('words the kind badge, with the friendly name of the legacy kind', () => {
    expect(activityKindLabel('decision')).toBe('Decision');
    expect(activityKindLabel('tool_call')).toBe('Tool call');
    expect(activityKindLabel('PLAYBOOK')).toBe('Older runbook');
    expect(activityKindLabel('')).toBe('Event');
    expect(activityKindLabel(null)).toBe('Event');
  });
});

describe('activityActorLabel', () => {
  it('names the pipeline actors and keeps a person as recorded', () => {
    expect(activityActorLabel('case_manager')).toBe('Case manager');
    expect(activityActorLabel('runbook_selector')).toBe('Runbook selector');
    expect(activityActorLabel('procedure_provenance')).toBe('Procedure record');
    expect(activityActorLabel('automation')).toBe('Automation');
    expect(activityActorLabel('')).toBe('System');
    expect(activityActorLabel(null)).toBe('System');
    expect(activityActorLabel('dsingh')).toBe('dsingh');
    expect(activityActorLabel('Case_Manager')).toBe('Case manager');
  });
});

describe('decisionRecordSentence (XFCM: the Summary decision line)', () => {
  it('says who settled the case and how, from the enum tokens only', () => {
    expect(
      decisionRecordSentence(
        'verdict=TRUE_POSITIVE status=escalated decision_by=system risk=29.09 cost=0.028701 confidence=0.88 auto_close_gate=class_disabled',
      ),
    ).toBe('Escalated by the system.');
    expect(
      decisionRecordSentence('verdict=FALSE_POSITIVE status=closed decision_by=agent risk=8.2 cost=0.01 confidence=0.95 auto_close_gate=cleared'),
    ).toBe('Closed by the AI agent.');
  });

  it('reads a row without the gate token, a withheld cost and no decider', () => {
    expect(
      decisionRecordSentence('verdict=TRUE_POSITIVE status=escalated decision_by=system risk=7.41 cost=0.02 confidence=0.9'),
    ).toBe('Escalated by the system.');
    expect(
      decisionRecordSentence('verdict=TRUE_POSITIVE status=escalated decision_by=system risk=7.41 cost=hidden confidence=0.9 auto_close_gate=class_disabled'),
    ).toBe('Escalated by the system.');
    expect(
      decisionRecordSentence('verdict=NEEDS_HUMAN status=needs_human decision_by=None risk=40 cost=0.02 confidence=0.5 auto_close_gate=not_closable'),
    ).toBe('Sent to an analyst.');
  });

  it('never names the verdict, confidence, risk, cost or gate', () => {
    const text = decisionRecordSentence(
      'verdict=TRUE_POSITIVE status=escalated decision_by=system risk=29.09 cost=0.028701 confidence=0.88 auto_close_gate=class_disabled',
    );
    expect(text).not.toMatch(/true positive|0\.88|29|0\.0287|auto-close/i);
  });

  it('returns null for anything else, prose included', () => {
    expect(decisionRecordSentence('Escalated for a person to review.')).toBeNull();
    expect(decisionRecordSentence('verdict=TRUE_POSITIVE status=escalated')).toBeNull();
    expect(decisionRecordSentence('')).toBeNull();
  });

  it('never reads an inherited property as a word', () => {
    expect(
      decisionRecordSentence('verdict=X status=constructor decision_by=toString risk=1 cost=0 confidence=0.1'),
    ).toBe('Constructor.');
  });
});

describe('decisionWords (FXA1: the Decision lane and the History share one mapping)', () => {
  // The fixed templates decide() writes (backend/app/engine/case_manager.py), verbatim.
  const AUTO = 'FALSE_POSITIVE auto-closed: confidence 0.87 >= 0.85 and risk 13.6 <= 30.0; objection window 1440m.';
  const TP_OFF = 'True positive routed to human: tp auto-close disabled.';
  const FP_OFF = 'False positive routed to human: fp auto-close disabled.';
  const FAIL_SAFE = 'No confident close decision; routing to human (fail-safe).';
  const bar = (conf: string, risk: string) =>
    `FALSE_POSITIVE routed to human: did not clear the auto-close bar (confidence ${conf} vs 0.85, risk ${risk} vs 30.0).`;

  it('words every engine template, never the raw record', () => {
    expect(decisionWords(AUTO)).toEqual({
      route: 'Closed automatically by the case policy.',
      why: 'It met the auto-close bar.',
    });
    for (const off of [TP_OFF, FP_OFF]) {
      expect(decisionWords(off)).toEqual({
        route: 'Sent to an analyst by the case policy.',
        why: 'Auto-close is off for this verdict.',
      });
    }
    expect(decisionWords(FAIL_SAFE)?.why).toBe('This verdict never closes automatically.');
    expect(decisionWords(bar('0.60', '12.0'))?.why).toBe('Confidence was below the auto-close bar.');
    expect(decisionWords(bar('0.90', '55.0'))?.why).toBe('Risk was above the auto-close bar.');
    expect(decisionWords(bar('0.60', '55.0'))?.why).toBe('Confidence was below and risk above the auto-close bar.');
    for (const raw of [AUTO, TP_OFF, FP_OFF, FAIL_SAFE, bar('0.60', '12.0')]) {
      const { route, why } = decisionWords(raw)!;
      expect(`${route} ${why}`).not.toMatch(/FALSE_POSITIVE|>=|<=|tp auto-close|fp auto-close|fail-safe|1440m/);
    }
  });

  it('reads the case manager record with its gate, as the record sentence does', () => {
    expect(
      decisionWords(
        'verdict=TRUE_POSITIVE status=escalated decision_by=system risk=7.41 cost=0.02 confidence=0.9 auto_close_gate=class_disabled',
      ),
    ).toEqual({ route: 'Sent to an analyst by the case policy.', why: 'Auto-close is off for this verdict.' });
    expect(
      decisionWords('verdict=TRUE_POSITIVE status=escalated decision_by=system risk=7.41 cost=hidden confidence=0.9'),
    ).toEqual({ route: 'Sent to an analyst by the case policy.', why: '' });
  });

  it('never says the AI closed a case: an automatic close is the case policy\'s (Round 17, #3)', () => {
    expect(
      decisionWords('verdict=FALSE_POSITIVE status=closed decision_by=agent risk=8.2 cost=0.01 confidence=0.95 auto_close_gate=cleared'),
    ).toEqual({ route: 'Closed automatically by the case policy.', why: 'It met the auto-close bar.' });
    expect(
      decisionWords('verdict=FALSE_POSITIVE status=resolved decision_by=agent risk=8.2 cost=0.01 confidence=0.95'),
    ).toEqual({ route: 'Resolved automatically by the case policy.', why: '' });
    // The record and the rationale of one automatic close read the same.
    expect(
      decisionWords('verdict=FALSE_POSITIVE status=closed decision_by=agent risk=8.2 cost=0.01 confidence=0.95')?.route,
    ).toBe(decisionWords('FALSE_POSITIVE auto-closed: confidence 0.95 >= 0.85 and risk 8.2 <= 30.0; objection window 60m.')?.route);
    for (const by of ['agent', 'system']) {
      const words = decisionWords(`verdict=FALSE_POSITIVE status=closed decision_by=${by} risk=8.2 cost=0.01 confidence=0.95`);
      expect(`${words?.route} ${words?.why}`).not.toMatch(/\bAI\b|agent/i);
    }
  });

  it('words a routing to a person one way, from the record or the rationale (FXF)', () => {
    // The case manager's record and the history rationale of one decision.
    const record = decisionWords(
      'verdict=NEEDS_HUMAN status=needs_human decision_by=system risk=40 cost=0.02 confidence=0.5 auto_close_gate=not_closable',
    );
    expect(record).toEqual({ route: 'Sent to an analyst by the case policy.', why: 'This verdict never closes automatically.' });
    expect(decisionWords(FAIL_SAFE)?.route).toBe(record?.route);
    expect(decisionWords(bar('0.60', '12.0'))?.route).toBe(record?.route);
    expect(`${record?.route}`).not.toMatch(/Left for an analyst|by the system/);
  });

  it('returns null for any other text, so the caller never shows it as it is', () => {
    expect(decisionWords('Escalated for a person to review.')).toBeNull();
    expect(decisionWords('gate=open route=human')).toBeNull();
    expect(decisionWords('')).toBeNull();
    expect(decisionWords(null)).toBeNull();
  });
});

describe('triggerSentenceText (FXA1: a severity range with equal ends)', () => {
  const lead = "'web_access' event from user vpatel (rule configured to investigate every occurrence)";

  it('reads equal ends as one value', () => {
    expect(triggerSentenceText(`${lead}; severity 30\u201330`)).toBe(`${lead}; severity 30`);
    expect(triggerSentenceText(`${lead}; severity 7.5\u20137.5`)).toBe(`${lead}; severity 7.5`);
  });

  it('keeps a real range and any other sentence as stored', () => {
    expect(triggerSentenceText(`${lead}; severity 30\u201375`)).toBe(`${lead}; severity 30\u201375`);
    expect(triggerSentenceText(lead)).toBe(lead);
    expect(triggerSentenceText('  ')).toBe('');
  });
});
