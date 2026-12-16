/**
 * One geometry (Round 20 CHATUI D2, D3; acceptance A51, the static half).
 *
 * The column model replaced the Round 13 inset and hang: `--chat-inset` and the hang
 * helpers appear nowhere in `soc/chat/**`, and every element takes its place from the one
 * column (`CHAT_COL`, `BLOCKS_COL`). The mark as the process line's first child is part
 * 2's (the process line); the measured edges are M6's.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';

import * as lane from '../message/lane';

const CHAT = path.resolve(__dirname, '..');

function sources(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === '__tests__') continue;
      out.push(...sources(full));
    } else if (/\.(tsx?|css)$/.test(entry.name)) out.push(full);
  }
  return out;
}

describe('one geometry (A51)', () => {
  it('no source names --chat-inset or the retired hang helpers', () => {
    const offenders: string[] = [];
    for (const file of sources(CHAT)) {
      const text = fs.readFileSync(file, 'utf8');
      for (const word of ['--chat-inset', 'BLOCK_HANG', 'cardHangPx', 'CARD_HANG_PX', 'HANG_FROM_PX', 'META_COL']) {
        if (text.includes(word)) offenders.push(`${path.relative(CHAT, file)}: ${word}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('the lane module exports the column, not the hang', () => {
    expect(Object.keys(lane)).toEqual(expect.arrayContaining(['CHAT_COL', 'BLOCKS_COL', 'PROSE_COL', 'CONTENT_COL', 'laneVars', 'wideBreaksOut']));
    for (const gone of ['BLOCK_HANG', 'cardHangPx', 'META_COL', 'READING_MEASURE']) expect(Object.keys(lane)).not.toContain(gone);
  });
});
