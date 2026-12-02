/**
 * DetectionModule: what the source said (Round 17, orchestrator D1). How the detection fired
 * (from the trigger's fields; an older trigger's stored sentence, three lines at most, the
 * whole sentence in its title), then the Entity row (value, Copy,
 * Ask AI and the scope words Evidence uses) and the Events row (a raw count and two recorded
 * times). No Rule or Source rows: the rule is the case title's and both are the inspector's.
 */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render as testingRender, screen, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { TooltipProvider } from '@/ui/tooltip';

import type { Case } from '@/lib/types';

import { DetectionModule, hasDetection } from '../DetectionModule';

function render(ui: ReactElement) {
  return testingRender(<TooltipProvider>{ui}</TooltipProvider>);
}

const CASE = {
  case_id: 'c1',
  rule_ids: ['ssh_bruteforce', 'vpn_spray'],
  source_name: 'IBM QRadar SIEM',
  entity: { type: 'ip', value: '203.0.113.9' },
  member_event_keys: ['k1', 'k2', 'k3'],
  trigger_reason: { sentence: '40 failed logins in 2 minutes from one address.' },
  first_seen_millis: Date.parse('2026-11-03T08:05:00Z'),
  last_seen_millis: Date.parse('2026-11-03T08:09:00Z'),
} as unknown as Case;

describe('DetectionModule', () => {
  it('reads an older trigger by its stored sentence, clamped, with the whole sentence in its title', () => {
    render(<DetectionModule c={CASE} />);
    const trigger = screen.getByTestId('summary-trigger');
    expect(trigger).toHaveTextContent('40 failed logins in 2 minutes from one address.');
    expect(trigger).toHaveClass('line-clamp-3');
    expect(trigger).toHaveAttribute('title', '40 failed logins in 2 minutes from one address.');
    expect(screen.getByTestId('summary-detection').querySelector('[data-provenance="source"]')).not.toBeNull();
  });

  it('shows the entity with Copy and its scope words, and the events with two recorded times', () => {
    render(<DetectionModule c={CASE} />);
    const entity = screen.getByTestId('summary-entity');
    expect(entity).toHaveTextContent('203.0.113.9');
    expect(within(entity).getByRole('button', { name: 'Copy entity' })).toBeInTheDocument();
    expect(screen.getByTestId('summary-entity-scope')).toHaveTextContent(/^IP · External$/);
    expect(screen.getByTestId('summary-events')).toHaveTextContent(/^3 events, 08:05 to 08:09 UTC$/);
  });

  it('uses the scope words Evidence uses: Internal for a private address, a host or a user', () => {
    const scope = (type: string, value: string) => {
      const { unmount } = render(<DetectionModule c={{ ...CASE, entity: { type, value } } as unknown as Case} />);
      const words = screen.getByTestId('summary-entity-scope').textContent;
      unmount();
      return words;
    };
    expect(scope('ip', '10.0.0.5')).toBe('IP · Internal');
    expect(scope('user', 'pnair')).toBe('User · Internal');
    expect(scope('host', 'web-01')).toBe('Host · Internal');
  });

  it('repeats neither the rule nor the source (D1)', () => {
    render(<DetectionModule c={CASE} />);
    const module = screen.getByTestId('summary-detection');
    expect(module).not.toHaveTextContent('ssh_bruteforce');
    expect(module).not.toHaveTextContent('vpn_spray');
    expect(module).not.toHaveTextContent('IBM QRadar SIEM');
    expect(within(module).queryByText(/^Rule$|^Source$/)).toBeNull();
  });

  it('opens Evidence from its link and Entities from the Entity label', () => {
    const onOpenEvidence = vi.fn();
    const onOpenEntities = vi.fn();
    render(<DetectionModule c={CASE} onOpenEvidence={onOpenEvidence} onOpenEntities={onOpenEntities} />);
    fireEvent.click(screen.getByTestId('summary-link-evidence'));
    expect(onOpenEvidence).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('summary-link-evidence')).toHaveAttribute('aria-keyshortcuts', 'Alt+2');
    fireEvent.click(screen.getByRole('button', { name: 'Entity, open Entities on Evidence' }));
    expect(onOpenEntities).toHaveBeenCalledTimes(1);
  });

  it('hides a row with no value, and leaves the lead out when the detection recorded none (Round 17 review)', () => {
    render(<DetectionModule c={{ case_id: 'c2', member_event_keys: ['k1'] } as unknown as Case} />);
    expect(screen.queryByTestId('summary-trigger')).toBeNull();
    expect(screen.getByTestId('summary-detection')).not.toHaveTextContent(/reason sentence|recorded no/i);
    expect(screen.queryByTestId('summary-entity')).toBeNull();
    expect(screen.getByTestId('summary-events')).toHaveTextContent(/^1 event$/);
  });

  it('leads with how the detection fired, never the rule, the entity or the internal phrase (Round 17 review)', () => {
    const trigger = {
      rule_value: 'LP-ES-RISK-0099',
      mode: 'every',
      n: 1,
      window_seconds: 120,
      observed_count: 6,
      entity: 'ip:192.0.2.62',
      severity_min: 50,
      severity_max: 50,
      sentence: "'LP-ES-RISK-0099' event from ip 192.0.2.62 (rule configured to investigate every occurrence); severity 50\u201350",
    };
    render(
      <DetectionModule
        c={{ ...CASE, entity: { type: 'ip', value: '192.0.2.62' }, trigger_reason: trigger } as unknown as Case}
      />,
    );
    const lead = screen.getByTestId('summary-trigger');
    expect(lead).toHaveTextContent(/^Every occurrence is investigated · severity 50$/);
    expect(lead).not.toHaveTextContent(/LP-ES-RISK|192\.0\.2\.62|rule configured/);
    // The entity shows once, in its own row.
    expect(screen.getByTestId('summary-detection').textContent?.match(/192\.0\.2\.62/g)).toHaveLength(1);
  });

  it('marks the Entity label as a link with an arrow, as every other Summary link is', () => {
    render(<DetectionModule c={CASE} onOpenEntities={vi.fn()} />);
    const link = screen.getByTestId('summary-entity-link');
    expect(link.querySelector('svg')).not.toBeNull();
    expect(link).toHaveAccessibleName('Entity, open Entities on Evidence');
  });

  it('puts the Entity and Events rows side by side when the module is wide', () => {
    render(<DetectionModule c={CASE} />);
    expect(screen.getByTestId('summary-detection-rows').className).toContain(
      '@[34rem]/detection:grid-cols-[4.5rem_minmax(0,1fr)_4.5rem_minmax(0,1fr)]',
    );
  });

  it('renders only when the source said something', () => {
    expect(hasDetection({ case_id: 'c' } as Case)).toBe(false);
    expect(hasDetection({ case_id: 'c', entity: { type: 'user', value: 'x' } } as unknown as Case)).toBe(true);
    expect(hasDetection({ case_id: 'c', trigger_reason: { sentence: 'Seen.' } } as unknown as Case)).toBe(true);
  });
});
