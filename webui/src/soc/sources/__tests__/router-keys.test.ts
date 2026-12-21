/**
 * Round 19 SRC (sources SPEC 5.2, 7.2 "the router keys"): `#/sources?sourceId=<id>&tab=<tab>`
 * is a durable deep link; a bad id is dropped; the tab word is written as given and checked
 * by the page.
 */
import { afterEach, describe, expect, it } from 'vitest';

import { optsFromHash, pageHash } from '../../router';

afterEach(() => {
  window.location.hash = '';
});

describe('sources deep link keys', () => {
  it('writes the source and its tab', () => {
    expect(pageHash('sources', { sourceId: 'demo-elastic', tab: 'test' })).toBe('#/sources?sourceId=demo-elastic&tab=test');
    expect(pageHash('sources')).toBe('#/sources');
  });

  it('drops an id the plain-id grammar refuses', () => {
    expect(pageHash('sources', { sourceId: 'bad id/../x' })).toBe('#/sources');
  });

  it('reads the source and the tab back from a link', () => {
    window.location.hash = '#/sources?sourceId=demo-elastic&tab=configuration';
    expect(optsFromHash()).toMatchObject({ sourceId: 'demo-elastic', tab: 'configuration' });
  });
});
