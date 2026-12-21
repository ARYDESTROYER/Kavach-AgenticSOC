/**
 * The hunt promptbooks (Round 20, HUNT SPEC 4.10.4, HUNT-D13).
 *
 * Plain data: six promptbooks, each `{slug, title, steps, tools}`. The chat prompt library maps
 * each through its own `book(slug, 'hunt', title, steps, tools)` at the end of `STARTER_PROMPTS`
 * (CHATUI's insertion point), so this file imports nothing from the chat package and nothing
 * from React. `tools` lists every chat tool the steps need: like every starter, a promptbook is
 * offered only when the caller may run all of them (fail closed).
 *
 * The first step of five promptbooks names a hunt of the built-in hunt library by its id
 * (`backend/app/hunts/library/*.toml`); the sixth runs the rare-values analysis. Each Demo
 * answers its first step at $0 (`backend/app/engine/demo_chat.py`).
 */

/** One hunt promptbook: its steps run in order in one conversation. */
export interface HuntPromptbook {
  /** The promptbook slug, unique among the starters (`starter:book:<slug>` once mapped). */
  readonly slug: string;
  /** The title the prompt library shows. */
  readonly title: string;
  /** The steps, sent one after another. */
  readonly steps: readonly string[];
  /** Every chat tool the steps need. */
  readonly tools: readonly string[];
}

/** The last step of every hunt promptbook: the hunt report, in the hunt report's sections. */
export const HUNT_REPORT_STEP =
  'Create a hunt report with these sections: Hypothesis, Scope and data, Queries run, Findings, Outcome, Recommendations, Data gaps.';

export const HUNT_PROMPTS: readonly HuntPromptbook[] = [
  {
    // HUC-01
    slug: 'hunt-password-spray',
    title: 'Password spraying this week',
    steps: [
      'Run the hunt hunt-auth-spray over the last 7 days.',
      'For each source address it found, did any sign-in succeed afterwards?',
      HUNT_REPORT_STEP,
    ],
    tools: ['run_hunt', 'hunt_analyze'],
  },
  {
    // HUC-09
    slug: 'hunt-new-sign-in-sources',
    title: 'New sign-in sources',
    steps: [
      'Run the hunt hunt-new-signin-source over the last 7 days.',
      'Investigate all logs from the account with the most new sign-in networks over the last 7 days.',
      HUNT_REPORT_STEP,
    ],
    tools: ['run_hunt', 'investigate_entity'],
  },
  {
    // HUC-03
    slug: 'hunt-web-exploit-upload',
    title: 'Web exploitation then upload',
    steps: [
      'Run the hunt hunt-web-exploit-then-upload over the last 7 days.',
      'For each source address it found, which web servers did it reach and what did it upload?',
      HUNT_REPORT_STEP,
    ],
    tools: ['run_hunt', 'investigate_entity'],
  },
  {
    // HUC-04
    slug: 'hunt-one-source-several-attacks',
    title: 'One source, several attacks',
    steps: [
      'Run the hunt hunt-multi-technique-source over the last 7 days.',
      'Investigate all logs from the source address with the most kinds of attack over the last 7 days.',
      HUNT_REPORT_STEP,
    ],
    tools: ['run_hunt', 'investigate_entity'],
  },
  {
    // HUC-14: generic, not the Demo's storyline.
    slug: 'hunt-web-tier-scan',
    title: 'Is a scan of our web servers a compromise?',
    steps: [
      'Run the hunt hunt-web-tier-scan over the last 7 days.',
      'Did any scanning source reach a web server with a successful connection afterwards?',
      HUNT_REPORT_STEP,
    ],
    tools: ['run_hunt', 'hunt_analyze'],
  },
  {
    // The rare-values analysis on process names, then the hosts' activity.
    slug: 'hunt-rare-processes',
    title: 'Rare processes on one host',
    steps: [
      'Which process names ran on at most two hosts in the last 7 days?',
      'What else did the hosts that ran them do over the same 7 days?',
      HUNT_REPORT_STEP,
    ],
    tools: ['hunt_analyze', 'investigate_entity'],
  },
];
