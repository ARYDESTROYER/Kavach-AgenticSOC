/**
 * Health › AI and models (HEALTH SPEC 6.5.4, caption "Calls by this process, last hour; budget
 * from the shared ledger"). The provider is named only with `models:read`; the budget caps
 * need `models:read` and the spend `models:read` and `cost:view` (the server leaves out what
 * the viewer may not read, HEALTH-D9).
 */
import { providerLabel } from '@/lib/provider-labels';
import { SettingRow } from '@/soc/pages/settings/primitives';
import { TimeText } from '@/soc/components/TimeText';

import { HEALTH_COPY, channelWord, providerStateWord } from '../copy';
import { formatCount, formatMs, formatPercent, formatUsd } from '../format';
import { explainModelCalls } from '../explain';
import { sectionState } from '../health-view';
import { HealthGroup, PageLink, RowValue } from '../parts';
import { RowTrend, type GroupProps } from './shared';

export function AiGroup({ health, t, can, trends }: GroupProps) {
  const ai = health.ai;
  const calls = ai.calls;
  const budget = ai.budget;
  const spend = budget?.spend ?? null;
  const stepText = trends.window === 'day' ? 'per 5 min' : `per ${trends.history?.step_seconds ?? 10} s`;
  const callsText =
    calls.calls === 0
      ? 'No model calls in the last hour'
      : `${calls.calls === 1 ? '1 call' : `${formatCount(calls.calls)} calls`} · ${formatCount(calls.errors)} failed${
          calls.latency_p95_ms !== null ? ` · about ${formatMs(calls.latency_p95_ms)} p95` : ''
        }`;

  const runtime = ai.runtime_ready
    ? health.demo_active
      ? 'Ready (Demo)'
      : ai.runtime_provider
        ? `Ready · ${providerLabel(ai.runtime_provider)}`
        : 'Ready'
    : ai.runtime_provider
      ? `No usable key for ${providerLabel(ai.runtime_provider)}`
      : 'No usable key';

  const breaker =
    ai.breaker_enforcing
      ? ai.breaker_open_keys > 0
        ? `Refusing calls on ${ai.breaker_open_keys === 1 ? '1 key' : `${formatCount(ai.breaker_open_keys)} keys`}`
        : 'Refusing calls on failing keys; none is open'
      : ai.breaker_open_keys > 0
        ? `Watching, not refusing (${ai.breaker_open_keys === 1 ? '1 key' : `${formatCount(ai.breaker_open_keys)} keys`} open)`
        : 'Watching, not refusing';

  return (
    <HealthGroup section="ai" state={sectionState(health, 'ai')} health={health}>
      <SettingRow
        variant="status"
        label="Investigation runtime"
        help="Whether the router and investigator models can be called."
        status={<RowValue tone={ai.runtime_ready ? 'neutral' : 'warning'}>{runtime}</RowValue>}
      />
      {ai.providers !== null ? (
        <SettingRow
          variant="status"
          label="Providers"
          help="Consecutive failures per provider; three in a row is reported."
          status={
            ai.providers.length === 0 ? (
              // The tracker counts calls to real providers only: the Demo's are simulated.
              <RowValue>{health.demo_active ? HEALTH_COPY.noProviderCallsDemo : HEALTH_COPY.noProviderCalls}</RowValue>
            ) : (
              <span className="flex min-w-0 flex-col items-start gap-1 text-sm sm:items-end">
                {ai.providers.map((p) => (
                  <RowValue key={`${p.provider}:${p.channel}`} tone={p.state === 'ok' ? 'neutral' : 'warning'}>
                    {providerLabel(p.provider)} {channelWord(p.channel)} · {providerStateWord(p.state, p.consecutive_failures)}
                    {p.state === 'ok' && p.last_success_at ? (
                      <>
                        {' · last answer '}
                        <TimeText value={p.last_success_at} kind="relative" />
                      </>
                    ) : null}
                  </RowValue>
                ))}
              </span>
            )
          }
        />
      ) : null}
      <SettingRow
        variant="status"
        label="Model calls"
        help="Calls recorded in the last hour, and how long they took."
        status={
          <RowValue
            explanation={calls.calls === 0 ? null : explainModelCalls(calls, callsText)}
            trend={
              <RowTrend
                trends={trends}
                t={t}
                series="llm_calls"
                failuresSeries="llm_errors"
                variant="bars"
                label="Model calls"
                failuresLabel="Failed"
                maxSuffix={stepText}
                format={(v) => formatCount(v)}
                fallbackSince={health.application.started_at}
              />
            }
          >
            {callsText}
          </RowValue>
        }
      />
      {calls.by_role.length ? (
        <SettingRow
          variant="status"
          label="By role"
          help="Which agent roles made the calls."
          status={<RowValue>{calls.by_role.map((r) => `${r.role} ${formatCount(r.calls)}`).join(' · ')}</RowValue>}
        />
      ) : null}
      <SettingRow
        variant="status"
        label="Circuit breaker"
        help="Whether failing model keys are refused."
        status={<RowValue tone={ai.breaker_enforcing && ai.breaker_open_keys > 0 ? 'warning' : 'neutral'}>{breaker}</RowValue>}
      />
      {budget ? (
        <SettingRow
          variant="status"
          label="AI budget"
          help="The daily and monthly caps and what happens when one is reached."
          status={
            <RowValue>
              {budget.budget_enabled && budget.daily_cap_usd !== null
                ? `${formatUsd(budget.daily_cap_usd)} a day · ${
                    budget.monthly_cap_usd !== null ? `${formatUsd(budget.monthly_cap_usd)} a month` : 'no monthly budget'
                  } · ${budget.on_exceed === 'block' ? 'blocks when spent' : 'warns when spent'}`
                : 'No daily budget'}
            </RowValue>
          }
        />
      ) : null}
      {spend ? (
        <>
          <SettingRow
            variant="status"
            label="AI spend today"
            help="Spend counted against the daily budget (UTC day)."
            status={
              <RowValue tone={spend.daily_band === 'over' ? 'critical' : spend.daily_band === 'warn' ? 'warning' : 'neutral'}>
                {spend.today_usd === null
                  ? 'Not measured'
                  : budget?.daily_cap_usd != null
                    ? `${formatUsd(spend.today_usd)} of ${formatUsd(budget.daily_cap_usd)} (${formatPercent(spend.daily_fraction)})`
                    : formatUsd(spend.today_usd)}
              </RowValue>
            }
            action={can('cost', 'view') ? <PageLink href="#/cost">Cost</PageLink> : undefined}
          />
          <SettingRow
            variant="status"
            label="This month"
            help="The last 30 days against the monthly budget."
            status={
              <RowValue>
                {spend.month_usd === null
                  ? 'Not measured'
                  : `${formatUsd(spend.month_usd)} · ${
                      budget?.monthly_cap_usd != null ? `of ${formatUsd(budget.monthly_cap_usd)}` : 'no monthly budget'
                    }`}
              </RowValue>
            }
          />
          <SettingRow
            variant="status"
            label="Chat today"
            help="Chat is outside the budget."
            status={<RowValue>{spend.chat_today_usd === null ? 'Not measured' : formatUsd(spend.chat_today_usd)}</RowValue>}
          />
        </>
      ) : null}
      {budget ? (
        <SettingRow
          variant="status"
          label="Events share"
          help="The share of the budget event investigations may use."
          status={
            <RowValue>
              {budget.events_share === null ? (
                'Not set'
              ) : budget.events_share_reached ? (
                budget.events_share_reached_at ? (
                  <>Reached at {t.dayTime(budget.events_share_reached_at)}</>
                ) : (
                  'Reached today'
                )
              ) : (
                `${formatPercent(budget.events_share)} · not reached`
              )}
            </RowValue>
          }
        />
      ) : null}
    </HealthGroup>
  );
}
