/**
 * Round 19 SRC (sources SPEC 5.3): "Copy report", the test as Markdown built in the
 * Console. Server strings are untrusted text (#9): every Markdown control character is
 * escaped with a backslash and newlines and tabs become spaces, so a value can never open
 * a link, a heading, a table or an image. No samples and no request bodies are copied.
 */
import { formatEventTime, type ViewerZone } from '@/lib/time';

const MD_SPECIAL = /[\\`*_\[\]<>#|!()]/g;

/** Escape one server string for Markdown and keep it on one line. */
export function escapeMarkdown(value: string | null | undefined): string {
  return String(value ?? '')
    .replace(/[\r\n\t\u2028\u2029]+/g, ' ')
    .replace(MD_SPECIAL, (ch) => `\\${ch}`)
    .trim();
}

export const STATUS_WORD: Record<string, string> = {
  pass: 'Pass',
  warn: 'Warning',
  fail: 'Failed',
  not_permitted: 'Not permitted',
  skipped: 'Skipped',
  info: 'Info',
};

export interface ReportCheck {
  id: string;
  group: string;
  title: string;
  status: string;
  summary: string;
  remediation?: string | null;
}

export interface ReportInput {
  name: string;
  type: string;
  endpoint: string | null;
  at: string | number | null;
  zone: ViewerZone;
  overall: string;
  groups: { title: string; checks: ReportCheck[] }[];
}

export function buildReportMarkdown(input: ReportInput): string {
  const lines: string[] = ['# Agentic SOC source test', ''];
  lines.push(`- Source: ${escapeMarkdown(input.name)}`);
  lines.push(`- Type: ${escapeMarkdown(input.type)}`);
  lines.push(`- Address: ${input.endpoint ? escapeMarkdown(input.endpoint) : 'none'}`);
  lines.push(`- Tested: ${input.at == null ? 'not tested' : escapeMarkdown(formatEventTime(input.at, { zone: input.zone }))}`);
  lines.push(`- Result: ${escapeMarkdown(input.overall)}`);
  for (const group of input.groups) {
    if (!group.checks.length) continue;
    lines.push('', `## ${escapeMarkdown(group.title)}`, '');
    for (const c of group.checks) {
      lines.push(`- ${STATUS_WORD[c.status] ?? escapeMarkdown(c.status)}, ${escapeMarkdown(c.title)}: ${escapeMarkdown(c.summary)}`);
      if (c.remediation) lines.push(`  - ${escapeMarkdown(c.remediation)}`);
    }
  }
  return `${lines.join('\n')}\n`;
}
