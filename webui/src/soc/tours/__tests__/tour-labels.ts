/**
 * The Console labels the tour copy quotes (Round 21 TOUR SPEC 9, 12.3), filled by the part 2
 * anchor audit from the Depends on facts of each step: `stepId -> { text, file }[]`. The copy
 * guard checks each `text` appears in one of the step's copies and verbatim in `file` (paths
 * under `webui/src/`), so a renamed label fails here before a tour quotes a word the page no
 * longer shows. Recorded in `docs/research/2026-12-round21/TOUR/AS-BUILT.md`.
 */
export interface QuotedLabel {
  text: string;
  file: string;
}

export const TOUR_LABELS: Readonly<Record<string, readonly QuotedLabel[]>> = {
  'console.nav': [
    { text: 'Overview', file: 'soc/registry.tsx' },
    { text: 'Triage', file: 'soc/registry.tsx' },
    { text: 'Intelligence', file: 'soc/registry.tsx' },
    { text: 'Analytics', file: 'soc/registry.tsx' },
    { text: 'Communication', file: 'soc/registry.tsx' },
    { text: 'Platform', file: 'soc/registry.tsx' },
  ],
  'console.case-manager': [
    { text: 'Case Manager', file: 'soc/registry.tsx' },
    { text: 'Triage a case', file: 'soc/tours/catalog.json' },
  ],
  'console.help': [{ text: 'Help Center', file: 'soc/registry.tsx' }],
  'case-manager.scopes': [
    { text: 'Active', file: 'soc/pages/CaseManager.tsx' },
    { text: 'All', file: 'soc/pages/CaseManager.tsx' },
    { text: 'Mine', file: 'soc/pages/CaseManager.tsx' },
    { text: 'Review', file: 'soc/pages/CaseManager.tsx' },
    { text: 'Event activity', file: 'soc/pages/casedetail/queue.ts' },
  ],
  'case-manager.tabs': [
    { text: 'Summary', file: 'soc/pages/CaseDetail.tsx' },
    { text: 'Evidence', file: 'soc/pages/CaseDetail.tsx' },
    { text: 'AI investigation', file: 'soc/pages/CaseDetail.tsx' },
    { text: 'Response', file: 'soc/pages/CaseDetail.tsx' },
    { text: 'Activity', file: 'soc/pages/CaseDetail.tsx' },
    { text: 'Chat', file: 'soc/pages/CaseDetail.tsx' },
    { text: 'Why this runbook', file: 'soc/runbooks/selection/method-words.ts' },
  ],
  'case-manager.facts': [
    { text: 'Case facts', file: 'soc/pages/CaseDetail.tsx' },
    { text: 'Chat', file: 'soc/pages/CaseDetail.tsx' },
  ],
  'chat.scope': [{ text: 'Auto', file: 'soc/chat/composer/format.ts' }],
  'chat.categories': [{ text: 'Learn the app', file: 'soc/chat/starters/CategoryPills.tsx' }],
  'logs.query': [{ text: 'Query syntax', file: 'soc/components/logs/explorer/QueryBar.tsx' }],
  'logs.chart': [
    { text: 'Split by', file: 'soc/components/logs/explorer/VolumeChart.tsx' },
    { text: 'Level', file: 'soc/components/logs/explorer/VolumeChart.tsx' },
    { text: 'Kind', file: 'soc/components/logs/explorer/VolumeChart.tsx' },
    { text: 'Source', file: 'soc/components/logs/explorer/VolumeChart.tsx' },
  ],
  'logs.fields': [{ text: 'Fields', file: 'soc/components/logs/explorer/LogsExplorer.tsx' }],
  'sources.test': [
    { text: 'Last test', file: 'soc/pages/Sources.tsx' },
    { text: 'Test', file: 'soc/sources/status.ts' },
  ],
  'sources.connectors': [
    { text: 'Add source', file: 'soc/pages/Sources.tsx' },
    { text: 'Browse connectors', file: 'soc/pages/Sources.tsx' },
    { text: 'Where do I find this?', file: 'soc/key-guides/KeyGuideTrigger.tsx' },
    { text: 'Ask a SOC administrator to connect one.', file: 'soc/sources/browse/BrowseConnectors.tsx' },
  ],
  'runbooks.trials': [
    { text: 'Start runbook', file: 'soc/runbooks/run/StartRunbookDialog.tsx' },
    { text: 'In trial (not published yet)', file: 'soc/runbooks/run/picker.ts' },
  ],
  'runbooks.library': [
    { text: 'Draft', file: 'soc/runbooks/shared/labels.ts' },
    { text: 'In review', file: 'soc/runbooks/shared/labels.ts' },
    { text: 'In trial', file: 'soc/runbooks/shared/labels.ts' },
    { text: 'Published', file: 'soc/runbooks/shared/labels.ts' },
    { text: 'Retired', file: 'soc/runbooks/shared/labels.ts' },
    { text: 'How a runbook is chosen', file: 'soc/runbooks/selection/method-words.ts' },
  ],
  'runbooks.runs': [
    { text: 'Response', file: 'soc/pages/CaseDetail.tsx' },
    { text: 'Why this runbook', file: 'soc/runbooks/selection/method-words.ts' },
    { text: 'A runbook that guides the agent can change what it concludes.', file: 'soc/runbooks/selection/method-words.ts' },
  ],
  'hunts.tabs': [
    { text: 'Reports', file: 'soc/hunts/text.ts' },
    { text: 'Leads', file: 'soc/hunts/text.ts' },
    { text: 'Schedule', file: 'soc/hunts/text.ts' },
    { text: 'Metrics', file: 'soc/hunts/text.ts' },
  ],
  'hunts.leads': [
    { text: 'Useful', file: 'soc/hunts/text.ts' },
    { text: 'Benign', file: 'soc/hunts/text.ts' },
    { text: 'Not enough information', file: 'soc/hunts/text.ts' },
    { text: 'Promote', file: 'soc/hunts/LeadActions.tsx' },
    { text: 'Investigate', file: 'soc/hunts/LeadActions.tsx' },
    { text: 'Mark benign', file: 'soc/hunts/LeadActions.tsx' },
  ],
};
