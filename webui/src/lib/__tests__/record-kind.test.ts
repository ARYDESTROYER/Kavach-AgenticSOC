/**
 * Round 20 (LOGS SPEC 6.3, A8; CHATUI requests 6 and 7): the one table of a record kind's
 * words. Cell words, plural filter words, the dimension, the kind line in every case and the
 * fallback of an older row without `record_kind`.
 */
import { describe, expect, it } from 'vitest';

import {
  ALL_KINDS_WORD,
  RECORD_KINDS,
  RECORD_KIND_BLOCK_TITLE,
  RECORD_KIND_DIMENSION,
  RECORD_KIND_GLYPH_NAME,
  UNDECLARED_KIND_TEXT,
  isAlertRow,
  isRecordKind,
  recordKindCountsText,
  recordKindFilterWord,
  recordKindLine,
  recordKindOf,
  recordKindWord,
  rowRecordKind,
} from '../record-kind';

describe('record kind words', () => {
  it('names the three kinds in their fixed order, with the cell and filter words', () => {
    expect(RECORD_KINDS).toEqual(['alert', 'event', 'undeclared']);
    expect(RECORD_KINDS.map(recordKindWord)).toEqual(['Alert', 'Event', 'Undeclared']);
    expect(RECORD_KINDS.map(recordKindFilterWord)).toEqual(['Alerts', 'Events', 'Undeclared']);
    expect(recordKindFilterWord('any')).toBe('All kinds');
    expect(recordKindFilterWord(null)).toBe(ALL_KINDS_WORD);
    expect(recordKindFilterWord(undefined)).toBe('All kinds');
  });

  it('carries the backend dimension, the block title and the one glyph set', () => {
    expect(RECORD_KIND_DIMENSION).toBe('Record kind');
    expect(RECORD_KIND_BLOCK_TITLE).toBe('Records by kind');
    expect(RECORD_KIND_GLYPH_NAME).toEqual({ alert: 'BellRing', event: 'Activity', undeclared: 'CircleDashed' });
  });

  it('reads a kind from a stored value or a cell word, and nothing else', () => {
    expect(recordKindOf('alert')).toBe('alert');
    expect(recordKindOf('Event')).toBe('event');
    expect(recordKindOf(' Undeclared ')).toBe('undeclared');
    expect(recordKindOf('alerts')).toBeNull();
    expect(recordKindOf('any')).toBeNull();
    expect(recordKindOf(3)).toBeNull();
    expect(isRecordKind('event')).toBe(true);
    expect(isRecordKind('Events')).toBe(false);
  });

  it('falls back to the role of an older row, never calling it undeclared', () => {
    expect(rowRecordKind({ record_kind: 'undeclared', role: 'events' })).toBe('undeclared');
    expect(rowRecordKind({ role: 'alerts' })).toBe('alert');
    expect(rowRecordKind({ role: 'events' })).toBe('event');
    expect(rowRecordKind({})).toBe('event');
    expect(rowRecordKind({ record_kind: 'bogus', role: 'alerts' })).toBe('alert');
    expect(isAlertRow({ record_kind: 'alert' })).toBe(true);
    expect(isAlertRow({ record_kind: 'undeclared', role: 'events' })).toBe(false);
  });

  it('writes the kind line for each kind with and without a feed, and keeps the older words', () => {
    const feed = { feed_id: 'ecs-alerts', feed_label: 'Detections' };
    expect(recordKindLine({ record_kind: 'alert', ...feed })).toBe('Alert, Detections feed');
    expect(recordKindLine({ record_kind: 'event', feed_id: 'ecs-logs', feed_label: 'ECS event logs' })).toBe('Event, ECS event logs feed');
    expect(recordKindLine({ record_kind: 'undeclared', feed_id: 'fw' })).toBe('Record, fw feed (the feed declares no role)');
    expect(recordKindLine({ record_kind: 'undeclared' })).toBe('Record (the source declares no role)');
    expect(recordKindLine({ record_kind: 'alert' })).toBe('Alert');
    expect(recordKindLine({ record_kind: 'event' })).toBe('Event');
    // An older row without record_kind keeps today's words.
    expect(recordKindLine({ role: 'alerts', ...feed })).toBe('Alert, Detections feed');
    expect(recordKindLine({ role: 'events' })).toBe('Event');
    expect(recordKindLine({})).toBe('Event');
    expect(UNDECLARED_KIND_TEXT).toBe(
      "Undeclared: this record's feed declares no role, so it is not known whether it is an alert or an event.",
    );
  });

  it('counts by kind in words, in order, zeros and unknown keys left out', () => {
    expect(recordKindCountsText({ event: 38, alert: 3 })).toBe('3 alerts, 38 events');
    expect(recordKindCountsText({ alert: 1, undeclared: 1 })).toBe('1 alert, 1 undeclared record');
    expect(recordKindCountsText({ undeclared: 1200, other: 4, event: 0 })).toBe('1,200 undeclared records');
    expect(recordKindCountsText(null)).toBe('');
    expect(recordKindCountsText({})).toBe('');
  });
});
