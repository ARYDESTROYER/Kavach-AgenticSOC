/**
 * Round 19 SRC (sources SPEC 5.3, 7.2): "Copy report" escapes every Markdown control
 * character in a server string, keeps it on one line, and copies no samples or bodies.
 */
import { describe, expect, it } from 'vitest';

import { buildReportMarkdown, escapeMarkdown } from '../copyReport';

describe('escapeMarkdown', () => {
  it('escapes each control character with a backslash', () => {
    for (const ch of ['\\', '`', '*', '_', '[', ']', '<', '>', '#', '|', '!', '(', ')']) {
      expect(escapeMarkdown(`a${ch}b`)).toBe(`a\\${ch}b`);
    }
  });
  it('turns newlines, tabs and line separators into spaces', () => {
    expect(escapeMarkdown('one\ntwo\tthree\r\nfour five')).toBe('one two three four five');
  });
  it('cannot open a link or an image', () => {
    expect(escapeMarkdown('![x](http://evil)')).toBe('\\!\\[x\\]\\(http://evil\\)');
  });
});

describe('buildReportMarkdown', () => {
  it('writes the heading, the facts and one line per check with its remediation', () => {
    const md = buildReportMarkdown({
      name: 'Prod *ES*',
      type: 'Elasticsearch',
      endpoint: 'https://es:9200',
      at: '2026-12-13T03:00:00Z',
      zone: 'utc',
      overall: 'Not ready: 1 problem to fix',
      groups: [
        {
          title: 'Connection',
          checks: [
            { id: 'C2', group: 'connection', title: 'Reach and TLS', status: 'fail', summary: "The server at 'es':9200 refused the connection.", remediation: 'Check the port.' },
          ],
        },
        { title: 'Empty', checks: [] },
      ],
    });
    expect(md.startsWith('# Agentic SOC source test\n')).toBe(true);
    expect(md).toContain('- Source: Prod \\*ES\\*');
    expect(md).toContain('- Tested: 2026-12-13 03:00:00 UTC');
    expect(md).toContain("- Failed, Reach and TLS: The server at 'es':9200 refused the connection.");
    expect(md).toContain('  - Check the port.');
    expect(md).not.toContain('## Empty');
  });
});
