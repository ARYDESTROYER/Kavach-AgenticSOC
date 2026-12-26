/**
 * Integration ruling I1 (CON-1, REC-1): Check the mapping names a parsed event's severity with the
 * band Logs and Case Manager show for it. The server sends that band as `level`, read from the score
 * the event is stored at; an older server sends only the OCSF `severity_id`, whose stored score
 * (10, 30, 50, 75, 90) is banded on the same 74/48/22/8 ladder here. The OCSF words (Informational,
 * Low, Medium, High) read one band lower than the queue, so they are never shown.
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { ReceiverParsedEvent } from '@/lib/types-sources';

import { ParsedEventItem, previewSeverity } from '../ParsePreviewPanel';

function event(severityId: number, level?: ReceiverParsedEvent['level']): ReceiverParsedEvent {
  return {
    ocsf: { class_name: null, severity_id: severityId, time: 0, message: '', src_ip: null, user: null, host: null, rule: null },
    filled: [],
    unmapped_keys: [],
    time_source: 'record',
    ...(level ? { level } : {}),
  };
}

describe('the parse preview severity (ruling I1)', () => {
  it.each([
    [1, 'Low'],
    [2, 'Medium'],
    [3, 'High'],
    [4, 'Critical'],
    [5, 'Critical'],
  ])('an older server: severity_id %s reads %s, as the queue shows its stored score', (id, word) => {
    expect(previewSeverity(event(id))).toBe(word);
  });

  it("the server's level wins over the OCSF id", () => {
    expect(previewSeverity(event(4, 'high'))).toBe('High');
    expect(previewSeverity(event(2, 'medium'))).toBe('Medium');
    expect(previewSeverity(event(1, 'info'))).toBe('Info');
  });

  it('an unreadable level falls back to the stored score', () => {
    expect(previewSeverity({ ...event(4), level: 'bogus' as never })).toBe('Critical');
  });

  it('renders the band on the event line, never the OCSF word', () => {
    render(
      <ul>
        <ParsedEventItem event={event(4)} formatTime={() => 'X'} />
        <ParsedEventItem event={event(3, 'high')} formatTime={() => 'X'} />
      </ul>,
    );
    expect(screen.getByText('Severity Critical')).toBeInTheDocument();
    expect(screen.getByText('Severity High')).toBeInTheDocument();
    expect(screen.queryByText('Severity Informational')).toBeNull();
  });
});
