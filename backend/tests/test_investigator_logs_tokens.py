"""Round 20 (LOGS SPEC 9.1 E5, LOGS-D17): the shipped v2 token default holds the worst case.

``InvestigatorLogsConfig().max_tokens`` must be at least 1.25 times the 95th percentile of the
cumulative tokens of the worst-case planner (``tests/investigator_token_planner.py``, the same one
``scripts/measure_investigator_tokens.py`` prints): every ``max_tool_calls`` on the heaviest tools,
twelve large member events, one to seven sources of large rows, through the real prompts, adapter
and digest rule. The figures are recorded in ``docs/research/2026-12-round20/logs/MEASURE.md``.
"""

from __future__ import annotations

from app.config import InvestigatorLogsConfig
from app.constants import PROMPT_DIGEST_TOKENS

from tests.investigator_token_planner import default_for, measure


async def test_the_shipped_token_default_holds_the_worst_case_planner() -> None:
    figures = await measure(20)
    config = InvestigatorLogsConfig()
    assert all(run["model_calls"] == config.max_tool_calls for run in figures["runs"])
    assert config.max_tokens >= 1.25 * figures["p95"]
    # The rule's own default: the smallest multiple of 10,000 at least 1.25 x p95, never over
    # 150,000 (past it LOGS-D17 lowers the digest threshold, then the tool calls).
    assert default_for(figures["p95"]) <= config.max_tokens <= 150_000
    assert PROMPT_DIGEST_TOKENS == 12_000


def test_the_rule_rounds_up_to_ten_thousand() -> None:
    assert default_for(88_283) == 120_000
    assert default_for(80_000) == 100_000
    assert default_for(80_001) == 110_000
