/**
 * UIG2's own grammar checks (Round 21 UIG2-D24): source-level, no build. UIG2 adds no rule to the
 * shared guards (UIL owns them this round) and no allow entry; these hold the package's changes
 * in place so a later edit cannot quietly undo them.
 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

const SRC = path.resolve(__dirname, '..', '..');
const read = (rel: string) => readFileSync(path.join(SRC, rel), 'utf8');
const tsxIn = (dir: string) =>
  readdirSync(path.join(SRC, dir))
    .filter((f) => f.endsWith('.tsx'))
    .map((f) => `${dir}/${f}`);

/** Every string literal (single, double or template) of a source, without comments. */
function classStrings(source: string): string[] {
  const noComments = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
  return noComments.match(/(['"`])(?:\\.|(?!\1)[^\\])*\1/g) ?? [];
}

describe('UIG2 grammar', () => {
  it('Hunts and the Logs explorer draw no bordered box but popovers and tooltips', () => {
    const offenders: string[] = [];
    for (const file of [...tsxIn('soc/hunts'), ...tsxIn('soc/components/logs/explorer')]) {
      for (const literal of classStrings(read(file))) {
        if (/rounded-(md|lg) border border-border/.test(literal) && !literal.includes('bg-popover')) {
          offenders.push(`${file}: ${literal.slice(0, 80)}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it('Logs and Team activity pass size="sm" to the header picker', () => {
    for (const file of ['soc/components/logs/explorer/LogsExplorer.tsx', 'soc/pages/TeamActivity.tsx']) {
      const source = read(file);
      const pickers = source.match(/<TimeRangePicker[\s\S]*?\/>/g) ?? [];
      expect(pickers.length, file).toBeGreaterThan(0);
      for (const picker of pickers) expect(picker, file).toMatch(/size="sm"/);
    }
  });

  it('the Hunts header has no Demo chip and no Hunts control carries the Demo reason as a title', () => {
    expect(read('soc/hunts/HuntsPage.tsx')).not.toMatch(/chip: 'Demo'/);
    for (const file of tsxIn('soc/hunts')) {
      const source = read(file);
      expect(source, file).not.toMatch(/title=\{[^}]*DEMO_DISABLED_REASON/);
      expect(source, file).not.toMatch(/title=\{disabledReason\}/);
    }
  });

  it('the Overview takes its phone strip words from kpi-strip-phone.ts', () => {
    const source = read('soc/pages/Overview.tsx');
    expect(source).toMatch(/from '@\/soc\/components\/kpi-strip-phone'/);
    for (const name of ['PHONE_STRIP_TILES', 'SHOW_ALL_FIGURES', 'SHOW_FEWER_FIGURES', 'PHONE_STRIP_HIDE']) {
      expect(source).toContain(name);
    }
    expect(source).not.toMatch(/['`]Show all figures/);
    expect(source).not.toMatch(/'Show fewer figures'/);
    expect(source).not.toMatch(/PHONE_KPI_COUNT/);
  });

  it('TimeRangePicker exports no formatStamp', () => {
    expect(read('soc/components/TimeRangePicker.tsx')).not.toMatch(/export function formatStamp/);
  });

  it('the Health page writes its checked and newest-row times as stamps', () => {
    for (const file of ['soc/health/HealthToolbar.tsx', 'soc/health/groups/AuditGroup.tsx']) {
      const source = read(file);
      expect(source, file).not.toMatch(/kind="event"/);
      expect(source, file).toMatch(/kind="stamp"/);
    }
  });

  it('Settings caps a form section\'s groups, not its chrome', () => {
    expect(read('soc/pages/Settings.tsx')).not.toMatch(/SETTINGS_FORM_MAX_WIDTH|saveWidth/);
    const primitives = read('soc/pages/settings/primitives.tsx');
    expect(primitives).toMatch(/'mt-6 space-y-10 xl:mt-8', measure === 'form' && SETTINGS_FORM_MAX_WIDTH/);
    expect(primitives).not.toMatch(/measure === 'form' \? SETTINGS_FORM_MAX_WIDTH : 'max-w-none'/);
  });

  it('the Dashboards header button carries no native title at the board limit', () => {
    expect(read('soc/pages/Dashboards.tsx')).not.toMatch(/title=\{BOARD_LIMIT_TEXT\}/);
  });
});
