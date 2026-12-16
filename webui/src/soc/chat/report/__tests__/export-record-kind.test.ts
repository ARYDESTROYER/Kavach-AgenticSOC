/**
 * The Kind cell in exports (Round 20 CHATUI D18, SPEC 4.3, A21): the golden table LOGS's
 * code writes (`test_chat_record_kind_golden.py`) exports the cell's word, "Alert", "Event"
 * or "Undeclared", in every format: CSV, Markdown, HTML, Word, Excel and JSON. The existing
 * export path is unchanged; the Kind cell is an ordinary string cell (`schema.ts` untouched),
 * so this test only pins it.
 */
import { describe, expect, it } from 'vitest';

import type { Report } from '@/lib/types';

import golden from '../../blocks/__fixtures__/record-kind.golden.json';
import { buildReportDoc } from '../model';
import { blockToCsv } from '../export/csv';
import { docxParts } from '../export/docx';
import { reportToHtml } from '../export/html';
import { reportToJson } from '../export/json';
import { reportToMarkdown } from '../export/markdown';
import { reportToXlsx } from '../export/xlsx';
import { parseBlock } from '../../blocks/schema';
import { NOW, sampleReport } from './fixtures';
import { parseXml, zipMap } from './zip-reader';

const RAW = golden.search_table[0] as Record<string, unknown>;
const WORDS = RAW.rows as unknown[][];
const KIND_COLUMN = (RAW.columns as Array<{ key: string }>).findIndex((c) => c.key === 'record_kind');
const KINDS = WORDS.map((row) => String(row[KIND_COLUMN]));

function report(): Report {
  const base = sampleReport();
  return {
    ...base,
    summary: null,
    items: [
      {
        id: 'it-k',
        kind: 'block' as const,
        block: RAW,
        note: null,
        source: { conversation_id: 'conv-1', message_id: 'msg-2', block_id: String(RAW.id) },
        scope: { window: 'last 7 days', sources: ['Corporate Elastic'], generated_by: 'demo-chat', app_version: '0.2.1', demo: true },
        added_at: '2026-12-15T06:00:00Z',
      },
    ],
  } as Report;
}

const doc = () => buildReportDoc(report(), { author: 'ana', appVersion: '0.2.1', generatedAt: NOW.toISOString(), sourceTurns: null });

describe('the Kind cell exports its word in every format (A21)', () => {
  it('reads the fixture’s words', () => {
    expect(KINDS).toEqual(['Alert', 'Event', 'Event', 'Undeclared', 'Alert']);
  });

  it('CSV', () => {
    const unquote = (cell: string) => cell.replace(/^"|"$/g, '');
    const lines = (blockToCsv(parseBlock(RAW) as never) ?? '').split(/\r?\n/).filter(Boolean);
    expect(unquote(lines[0].split(',')[KIND_COLUMN])).toBe('Kind');
    expect(lines.slice(1).map((line) => unquote(line.split(',')[KIND_COLUMN]))).toEqual(KINDS);
  });

  it('Markdown and HTML', () => {
    // LOGS marks the column untrusted, so the human formats set it as a code span, as
    // they set every log value; the word itself is LOGS's.
    const md = reportToMarkdown(doc(), { defang: false });
    const html = reportToHtml(doc(), { defang: false });
    const mdRows = md.split('\n').filter((line) => line.startsWith('| 2026-12-15'));
    expect(mdRows.map((line) => line.split(' | ')[1].replace(/`/g, ''))).toEqual(KINDS);
    for (const word of new Set(KINDS)) expect(html).toContain(`<td><code>${word}</code></td>`);
  });

  it('Word', () => {
    const xml = parseXml(docxParts(doc(), { defang: false }).document);
    const rows = Array.from(xml.getElementsByTagName('w:tr')).map((tr) =>
      Array.from(tr.getElementsByTagName('w:tc')).map((tc) => tc.textContent ?? ''),
    );
    const head = rows.find((r) => r.includes('Kind'));
    expect(head).toBeDefined();
    const at = head!.indexOf('Kind');
    const body = rows.slice(rows.indexOf(head!) + 1, rows.indexOf(head!) + 1 + KINDS.length);
    expect(body.map((r) => r[at])).toEqual(KINDS);
  });

  it('Excel', () => {
    const parts = zipMap(reportToXlsx(doc(), { now: NOW }));
    const sheets = [...parts.entries()].filter(([k]) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k)).map(([, v]) => v.text);
    const sheet = sheets.find((text) => text.includes('<t xml:space="preserve">Kind</t>'));
    expect(sheet).toBeDefined();
    for (const word of new Set(KINDS)) expect(sheet).toContain(`<t xml:space="preserve">${word}</t>`);
  });

  it('JSON: the report exactly as received', () => {
    const json = JSON.parse(reportToJson(report()));
    expect(json.report.items[0].block.rows.map((row: unknown[]) => row[KIND_COLUMN])).toEqual(KINDS);
  });
});
