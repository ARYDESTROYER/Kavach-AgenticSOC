---
title: Guided tours
description: Short tours of the Agentic SOC 0.2 Console, where to start them, and how the one offer to new accounts works.
---

# Guided tours

This guide applies to **Agentic SOC 0.2.2** and later in the 0.2 line. It is for anyone new to
the Console, and for administrators who want to know what a tour shows and what it records.

A guided tour is a few short steps on the page you are using. Each step points at one part of
the page and says what it is for. A tour never changes a case, a setting or a source: it only
shows where things are. You can leave a tour at any step and resume it later in the same
browser tab.

## The tours

| Tour | What it covers | Who can take it |
| --- | --- | --- |
| **Get to know the Console** | How the Console is laid out, where your queue is, how to jump anywhere with search, and where help is | Everyone |
| **Triage a case** | The queue, opening a case, what the agent found, the views of one case, acting on it, and its facts | People who can read cases |
| **Ask the assistant** | How to ask a question, choosing what it reads, suggestions from your work, ready-made questions and your conversations | Everyone |
| **Search logs** | The query bar, the sources a query runs on, the chart over time, the fields in the results and one record | People who can read sources |
| **Connect and test a source** | Coverage at a glance, your sources, each source's page and last test, and adding a source with its connectors and vendor presets | People who can read sources |
| **Work with runbooks** | The runbook figures, trials, the library and its states, rules with no runbook, and runs on cases | People who can read runbooks |
| **Hunts and the daily review** | Whether the daily event review runs, its reports by day, what a report found and how to work a lead | People who can read hunts |

A tour adapts to you. A step about an action you cannot take says so instead of showing the
action, and in Demo mode a step says what the sample data shows. On a phone, steps that point
at something only a wider screen shows are left out.

The triage tour needs a case to show you the case steps. If none is open when you reach the
queue step, **Next** opens the first case in your queue. If the queue is empty, the tour shows
where cases will appear and ends there.

## Start a tour

- **Help Center.** The **Guided tours** panel lists every tour you can take, with its length
  and whether you have taken it. Choose **Take the tour**, **Take it again** or **Resume**.
- **Search.** Press Ctrl+K (Cmd+K on a Mac) and type `tour`, or a word from the tour, such as
  `logs` or `preset`. The tours appear under **Guided tours**.
- **Page help.** On Logs, Sources, Runbooks and Hunts, the help beside the page title ends with
  **Take the tour of this page**.
- **Case Manager.** The view menu has **Take the triage tour** after **Keyboard shortcuts**.
  The help in the queue's band (or **About Case Manager** in the view menu, when the band is
  narrow) offers it too, and so does the empty pane until you have taken it.
- **Chat.** On a new chat, choose **Learn the app**, or open the prompt library and choose
  the **App help** filter, then choose **Take the chat tour**.
- **What's new.** A highlight about a feature with a tour has **Take the tour**, in the
  welcome dialog and on the What's new page.

Starting a tour closes the menu, dialog or help that started it. When the tour ends, focus
returns to the control you started it from.

## The one offer to new accounts

A new account is offered **Get to know the Console** once, as a small notice in the corner of
the page. The notice:

- shows at most three times, once per browser tab, until you start the tour or choose
  **Don't show again** (**Not now** hides it in that tab only);
- never shows in a browser tab where What's new opened, and never on Chat;
- after the setup wizard, waits for the next page load; and
- can be reached from the keyboard with Alt+T.

**Don't show again** turns the offer off at once, with no confirmation. The setting is
**Offer guided tours** in **Settings**, **Account**, **Appearance** (the Help Center panel's
**Tour offers in Settings** link goes there). Switching it back on does not bring back an
offer that was already cleared, because the tours never go away: every tour stays in the Help
Center, search and page help whichever way the switch is set. Existing accounts are not
offered a tour; they can start one from any of the places above.

## Keyboard and screen readers

Each step is a small, non-modal panel. Focus moves to the step's title when it appears, and the
page behind stays usable.

- **Next** and **Back** move between steps, as do the Right and Left arrow keys while focus
  is in the step; Escape or **Close the tour** ends it.
- On Case Manager, Alt+1 to Alt+6 still change the case view and `]` still shows or hides the
  case facts while a step shows, with focus in the page or in the step. Any other key typed in
  a step belongs to the step.
- The progress line reads the tour's name and "Step 2 of 6", so a screen reader announces where
  you are.
- With **Reduce motion** on, nothing in a tour moves: the highlight and the step appear in
  place.

## Phones

On a phone, a step is a sheet at the bottom of the screen and the part of the page it points at
is scrolled into view above it. When that part sits at the foot of the screen, such as the chat
composer, the sheet moves to the top, under the bar, so it never covers what it points at. Steps
whose target lives in the navigation menu point at the menu button instead, or are left out.

## Try the tours in Demo mode

Demo mode fills the Console with sample cases, sources, runbooks and hunt reports, so every
step has something to point at. See [Run the demo](demo.md).

## What a tour records

Finishing a tour saves the tour's name and version to your account, so the Help Center can say
**Taken** on any browser. That save is recorded as a change to your personal preferences in the
audit log, like any other preference you change. The offer to new accounts is saved to your
account too, without an audit row: each showing lowers the number of showings left, and **Take
the tour** from the offer, **Don't show again** and the **Offer guided tours** switch change it.
Starting, pausing and closing early are not saved; the step you paused on is kept only in that
browser tab.

A tour calls no model and sends no query of its own. A tour that opens a page loads it as
opening it yourself does, with the same reads and audit rows. On the triage tour, **Next** can
open the first case in your queue; if you can read sources, the case then reads its own events
from its source, recorded in the audit log as a view of the case's events. The **Search logs**
tour opens **Logs**, which runs its opening search on the sources you can read.

## Next steps

- [Create your first case](first-case.md)
- [Run the demo](demo.md)
