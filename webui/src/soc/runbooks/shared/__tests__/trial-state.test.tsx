/**
 * Round 17 runbook trials, part T1: the "In trial" state in the shared runbook vocabulary.
 * The library state label, the governance chip (the info status token, never the success
 * one: a trial is under evaluation, not a success) and the client paths of the trial routes.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

import { RUNBOOK_STATE_LABEL } from '../labels';
import { GovernanceBadge } from '../chips';

describe('the In trial state', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('is labelled "In trial", never with the retired word or a dash', () => {
    expect(RUNBOOK_STATE_LABEL.trial).toBe('In trial');
    for (const label of Object.values(RUNBOOK_STATE_LABEL)) {
      expect(label).not.toMatch(/playbook|functioning|[\u2013\u2014]/i);
    }
  });

  it('renders the governance chip with the info token and the version', () => {
    render(<GovernanceBadge state="trial" version={5} />);
    const chip = screen.getByText('In trial').closest('[data-governance]') as HTMLElement;
    expect(chip.getAttribute('data-governance')).toBe('trial');
    expect(chip.className).toContain('text-info-text');
    expect(chip.className).not.toContain('success');
    expect(chip.textContent).toContain('v5');
  });

  it('keeps the existing version states as they were', () => {
    render(<GovernanceBadge state="superseded" />);
    expect(screen.getByText('Replaced')).toBeTruthy();
  });

  it('calls the trial routes on the runbook path', async () => {
    const api = await import('@/lib/api');
    const spy = vi.spyOn(api, 'request').mockResolvedValue({} as never);
    const client = await import('@/lib/api-runbooks');
    await client.getRunbookTrial('op brute');
    await client.getRunbookTrialRecords('op brute', { cursor: 'abc' });
    await client.startRunbookTrial('op brute', { version: 5, content_hash: 'a'.repeat(64), expected_revision: 3 });
    await client.stopRunbookTrial('op brute', { reason: 'Enough evidence' });
    expect(spy.mock.calls.map((call) => [call[0], call[1]])).toEqual([
      ['GET', 'runbooks/op%20brute/trial'],
      ['GET', 'runbooks/op%20brute/trial/records'],
      ['POST', 'runbooks/op%20brute/trial'],
      ['POST', 'runbooks/op%20brute/trial/stop'],
    ]);
  });
});
