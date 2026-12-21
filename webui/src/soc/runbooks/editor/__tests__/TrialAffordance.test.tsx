/**
 * Round 19 TRIAL (SPEC §5.1, §7): the trial control a publisher always sees, one test per row
 * of the spec's table, then the chooser and the in-memory navigation requests in the editor.
 */
import { describe, expect, it } from 'vitest';

import { BUILTIN_TRIAL_TEXT, PUBLISHER_TRIAL_TEXT, RETIRED_TRIAL_TEXT, UNSAVED_TRIAL_TEXT } from '../../trial/text';
import { trialAffordance, type TrialAffordanceInput } from '../trialAffordance';

const base: TrialAffordanceInput = {
  isNew: false,
  demo: false,
  canPublish: true,
  canManage: true,
  builtin: false,
  retired: false,
  hasLive: true,
  hasWorking: false,
  trialRunning: false,
  dirty: false,
  eligibility: null,
};
const eligible = { eligible: true, reason: null, message: '' };

describe('the trial affordance (SPEC §5.1)', () => {
  it('a built-in: Start trial held back with the builtin sentence and Duplicate for a manager', () => {
    expect(trialAffordance({ ...base, builtin: true })).toEqual({
      control: 'start',
      ready: false,
      reason: { kind: 'reason', text: BUILTIN_TRIAL_TEXT, duplicate: true },
    });
    expect(trialAffordance({ ...base, builtin: true, canManage: false }).reason).toEqual({ kind: 'reason', text: BUILTIN_TRIAL_TEXT, duplicate: false });
  });

  it('a retired runbook: Start trial held back with how to get one', () => {
    expect(trialAffordance({ ...base, retired: true, hasLive: false })).toEqual({
      control: 'start',
      ready: false,
      reason: { kind: 'reason', text: RETIRED_TRIAL_TEXT },
    });
  });

  it('published, no working version, no trial: Trial a change', () => {
    expect(trialAffordance(base)).toEqual({ control: 'change', reason: null });
  });

  it('an eligible saved working version: Start trial ready, no reason', () => {
    expect(trialAffordance({ ...base, hasWorking: true, eligibility: eligible })).toEqual({ control: 'start', ready: true, reason: null });
  });

  it('an ineligible working version (same_as_live included): held back with the server sentence', () => {
    const message = "This version's text is the live version's, so both investigations would get the same guidance.";
    const a = trialAffordance({ ...base, hasWorking: true, eligibility: { eligible: false, reason: 'same_as_live', message } });
    expect(a).toEqual({ control: 'start', ready: false, reason: { kind: 'reason', text: `Start trial is not available: ${message}` } });
  });

  it('unsaved edits: held back until saved or discarded', () => {
    expect(trialAffordance({ ...base, hasWorking: true, eligibility: eligible, dirty: true })).toEqual({
      control: 'start',
      ready: false,
      reason: { kind: 'reason', text: UNSAVED_TRIAL_TEXT },
    });
  });

  it('a running trial: Publish leads (Stop trial in More)', () => {
    expect(trialAffordance({ ...base, hasWorking: true, trialRunning: true }).control).toBe('running');
  });

  it('a manager without publish: no control, the muted line', () => {
    expect(trialAffordance({ ...base, canPublish: false, hasWorking: true })).toEqual({
      control: 'none',
      reason: { kind: 'muted', text: PUBLISHER_TRIAL_TEXT },
    });
  });

  it('a new runbook, or a reader: nothing', () => {
    expect(trialAffordance({ ...base, isNew: true })).toEqual({ control: 'none', reason: null });
    expect(trialAffordance({ ...base, canPublish: false, canManage: false })).toEqual({ control: 'none', reason: null });
  });

  it('Demo mode shows the control a publisher would see (the dialogs hold the submit back)', () => {
    expect(trialAffordance({ ...base, demo: true })).toEqual({ control: 'change', reason: null });
    expect(trialAffordance({ ...base, demo: true, hasWorking: true, eligibility: eligible })).toEqual({ control: 'start', ready: true, reason: null });
  });

  it('an older server with no eligibility shows no Start trial (Round 17)', () => {
    expect(trialAffordance({ ...base, hasWorking: true, eligibility: null }).control).toBe('none');
  });
});
