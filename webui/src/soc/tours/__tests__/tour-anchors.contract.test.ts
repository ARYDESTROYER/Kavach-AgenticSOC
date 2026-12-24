/**
 * The tour anchors' contract (Round 21 TOUR SPEC 6.1, 6.2, 12.3; S19, TOUR-D7, TOUR-D24):
 * every anchor a definition names is a shell alias or a `data-tour` attribute in the file the
 * part 2 anchor audit put it in; every `data-tour` literal in the source follows the grammar
 * and is used by a definition; and every literal an alias selects is still drawn by the shell.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { FEATURES } from '../../registry';
import { ALIASES } from '../anchors';
import { TOUR_DEFS } from '../defs';
import { ANCHOR_ID_PATTERN, type TourDef } from '../types';

const SRC = path.resolve(__dirname, '..', '..', '..');
const read = (rel: string): string => readFileSync(path.join(SRC, rel), 'utf8');

/** Where each page anchor is set (as built, recorded in `TOUR/AS-BUILT.md`). */
const ANCHOR_FILES: Readonly<Record<string, readonly string[]>> = {
  'cm.scopes': ['soc/pages/CaseManager.tsx'],
  'cm.queue-row': ['soc/pages/CaseManager.tsx'],
  'cm.queue-empty': ['soc/pages/CaseManager.tsx'],
  'cm.meta': ['soc/pages/casedetail/CaseHeaderMeta.tsx'],
  'cm.verdict': ['soc/pages/casedetail/summary/SituationBand.tsx'],
  'cm.tabs': ['soc/pages/CaseDetail.tsx'],
  'cm.take-action': ['soc/pages/CaseDetail.tsx'],
  'cm.facts': ['soc/pages/CaseDetail.tsx'],
  'chat.title': ['soc/chat/workspace/ThreadToolbar.tsx'],
  'chat.composer': ['soc/chat/composer/Composer.tsx'],
  'chat.scope': ['soc/chat/composer/ScopeControls.tsx', 'soc/chat/workspace/ScopeLine.tsx'],
  'chat.starters': ['soc/chat/workspace/StartLayout.tsx'],
  'chat.starter': ['soc/chat/workspace/StartLayout.tsx'],
  'chat.categories': ['soc/chat/starters/CategoryPills.tsx'],
  'chat.history': ['soc/chat/workspace/HistoryRail.tsx', 'soc/chat/workspace/ThreadToolbar.tsx'],
  'logs.query-bar': ['soc/components/logs/explorer/QueryBar.tsx'],
  'logs.sources': ['soc/components/logs/explorer/SourceStrip.tsx'],
  'logs.chart': ['soc/components/logs/explorer/VolumeChart.tsx'],
  'logs.fields': ['soc/components/logs/explorer/LogsExplorer.tsx'],
  'logs.event-row': ['soc/components/logs/EventTable.tsx', 'soc/components/logs/EventPhoneList.tsx'],
  'src.figures': ['soc/pages/Sources.tsx'],
  'src.first-run': ['soc/pages/Sources.tsx'],
  'src.list': ['soc/pages/Sources.tsx'],
  'src.source-link': ['soc/pages/Sources.tsx'],
  'src.last-test': ['soc/pages/Sources.tsx'],
  'src.add': ['soc/pages/Sources.tsx'],
  'src.browse': ['soc/pages/Sources.tsx'],
  'src.demo-note': ['soc/pages/Sources.tsx'],
  'rb.figures': ['soc/pages/Runbooks.tsx'],
  'rb.trials': ['soc/runbooks/library/TrialsPanel.tsx'],
  'rb.library': ['soc/pages/Runbooks.tsx'],
  'rb.gaps': ['soc/pages/Runbooks.tsx'],
  'rb.runs': ['soc/pages/Runbooks.tsx'],
  'hunt.demo-note': ['soc/hunts/HuntsPage.tsx'],
  'hunt.tabs': ['soc/hunts/HuntsPage.tsx'],
  'hunt.days': ['soc/hunts/ReportsTab.tsx'],
  'hunt.summary': ['soc/hunts/ReportView.tsx'],
  'hunt.lead-actions': ['soc/hunts/LeadActions.tsx'],
};

/** The components that pass a `data-tour` prop through to their root element. */
const FORWARDERS = ['soc/components/KpiStrip.tsx', 'soc/components/DemoNotice.tsx'];

function named(): Set<string> {
  const ids = new Set<string>();
  for (const def of Object.values(TOUR_DEFS) as TourDef[]) {
    for (const step of def.steps) {
      for (const id of [step.anchor, ...(step.fallbacks ?? []), step.phone]) if (typeof id === 'string') ids.add(id);
    }
  }
  return ids;
}

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) {
      if (name === '__tests__' || name === 'test' || name === 'node_modules') continue;
      sourceFiles(full, out);
    } else if (/\.(tsx?|jsx?)$/.test(name) && !/\.(test|spec)\.[tj]sx?$/.test(name)) {
      out.push(full);
    }
  }
  return out;
}

const literal = (id: string): string => `data-tour="${id}"`;

describe('the anchors a definition names', () => {
  const ids = named();

  it('are each a shell alias or a page anchor in the grammar of TOUR-D24', () => {
    for (const id of ids) {
      expect(ANCHOR_ID_PATTERN.test(id), id).toBe(true);
      expect(id in ALIASES || id in ANCHOR_FILES, `${id} has a home`).toBe(true);
    }
  });

  it('are set as data-tour attributes in the file the anchor audit names', () => {
    for (const id of ids) {
      if (id in ALIASES) continue;
      for (const file of ANCHOR_FILES[id]) expect(read(file), `${id} in ${file}`).toContain(literal(id));
    }
  });

  it('leave no anchor in the table that no step names (S19)', () => {
    for (const id of Object.keys(ANCHOR_FILES)) expect(ids.has(id), id).toBe(true);
  });
});

describe('every data-tour literal in the source', () => {
  const files = sourceFiles(SRC);
  const found = new Map<string, Set<string>>();
  for (const file of files) {
    const rel = path.relative(SRC, file).split(path.sep).join('/');
    if (rel === 'soc/tours/anchors.ts') continue; // the resolver's own selector template
    const text = readFileSync(file, 'utf8');
    for (const m of text.matchAll(/data-tour=["']([^"']*)["']|['"]data-tour['"]\s*:\s*['"]([^"']*)['"]/g)) {
      const id = m[1] ?? m[2] ?? '';
      if (!found.has(id)) found.set(id, new Set());
      found.get(id)!.add(rel);
    }
  }

  it('follows the grammar and is used by a definition', () => {
    const ids = named();
    expect(found.size).toBeGreaterThan(20);
    for (const [id, where] of found) {
      expect(ANCHOR_ID_PATTERN.test(id), `${id} in ${[...where].join(', ')}`).toBe(true);
      expect(ids.has(id), `${id} in ${[...where].join(', ')} is named by a step`).toBe(true);
    }
  });

  it('sits only in the files the anchor audit names', () => {
    for (const [id, where] of found) {
      for (const file of where) expect(ANCHOR_FILES[id], `${id} in ${file}`).toContain(file);
    }
  });

  it('is never set by the shell or the entry gate', () => {
    for (const shell of ['soc/AppShell.tsx', 'soc/components/NavSidebar.tsx', 'soc/App.tsx', 'soc/whats-new/WhatsNewGate.tsx']) {
      expect(read(shell)).not.toMatch(/data-tour=/);
    }
  });

  it('is passed through by KpiStrip and DemoNotice to their root', () => {
    for (const file of FORWARDERS) expect(read(file)).toMatch(/data-tour=\{tour\}/);
  });
});

describe('the shell literals the aliases select', () => {
  it('are drawn where the aliases expect them', () => {
    const nav = read('soc/components/NavSidebar.tsx');
    expect(nav).toContain('aria-label="Primary navigation"');
    expect(nav).toMatch(/className="nav-clip[ "]/);
    expect(nav).toContain('data-testid={`nav-${item.id}`}');
    const shell = read('soc/AppShell.tsx');
    expect(shell).toContain('aria-label="Open navigation"');
    expect(shell).toContain('data-testid="top-bar-search"');
    expect(shell).toContain('aria-label="Open search"');
    expect(shell).toContain('id="socMain"');
    expect(read('soc/components/DemoIndicator.tsx')).toContain('data-testid="demo-indicator"');
    const header = read('soc/components/PageHeader.tsx');
    expect(header).toContain("data-page-header={embedded ? 'embedded' : 'page'}");
    expect(header).toContain('data-page-header-title-row=""');
  });

  it('name navigation rows that exist', () => {
    const ids = new Set(FEATURES.flatMap((item) => [item.id, ...(item.children ?? []).map((child) => child.id)]));
    expect(ids.has('case_manager')).toBe(true);
    expect(ids.has('docs')).toBe(true);
    expect(ALIASES['shell.case-manager'].desktop).toEqual(['[data-testid="nav-case_manager"]']);
    expect(ALIASES['shell.help'].desktop).toEqual(['[data-testid="nav-docs"]']);
  });

  it('never select the 6px navigation strip', () => {
    for (const selector of [...ALIASES['shell.nav'].desktop, ...(ALIASES['shell.nav'].phone ?? [])]) {
      expect(selector).not.toContain('nav-strip');
    }
  });
});
