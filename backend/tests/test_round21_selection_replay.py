"""R21-RBS part 3: replay never asks a model to choose a runbook (SPEC 5.9, RBS-D11).

The replay stack builds its pipeline with ``runbook_selection_model=False``, so AI picks from a
shortlist runs its code path even on a close call, and the run's report names the method with
``model_calls`` false.
"""

from __future__ import annotations

import json

import pytest

from app import config as config_module
from app.constants import RUNBOOK_SELECTION_LEDGER_SURFACE, USAGE_INDEX
from app.engine import runbook_select as RS
from app.engine.runbook_selection_eval import gate

from tests.replay_support import (
    capture,
    capture_candidate,
    fixture_id_for,
    quiet,
    replay_params,
    report_of,
    run_replay,
    seed_corpus,
)
from tests.test_round21_selection_ai import EXACT, _ai_prefs
from tests.test_round21_selection_contract import _named_cluster
from tests.test_round21_selection_contract import scored_available  # noqa: F401 (fixture)

SELECT_MARKER = "[agentic-soc runbook-select v1]"


@pytest.fixture
def ai_available(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(config_module, "RUNBOOK_SELECTION_AVAILABLE_MODES", ("rules", "scored", "ai_shortlist"))


def _selection_rows(es) -> list[dict]:
    return [doc for index, docs in es.docs.items() if index.startswith(USAGE_INDEX)
            for doc in docs.values() if doc.get("surface") == RUNBOOK_SELECTION_LEDGER_SURFACE]


@pytest.mark.asyncio
async def test_replay_never_calls_model_for_selection(app_state, mock_provider, tmp_path, ai_available) -> None:
    app_state.secrets.jobs_artifact_dir = str(tmp_path)
    await quiet(app_state)
    await seed_corpus(app_state)
    await app_state.update_prefs(_ai_prefs(app_state.prefs))
    cluster = _named_cluster(EXACT[0], name=EXACT[1], technique=EXACT[2], ip="203.0.113.121")
    # The cluster is a close call under AI picks, so the live pipeline would ask the model.
    inputs = RS.selection_input_from_cluster(cluster, app_state.prefs)
    assert RS.select(inputs, gate.builtin_catalogue(), RS.context_from_prefs(app_state.prefs)).needs_model
    candidate = capture_candidate(cluster, app_state.prefs)
    await app_state.replay_fixtures.sink(candidate)
    fixture_id = fixture_id_for(candidate)
    mock_provider.calls.clear()
    job = await run_replay(app_state, replay_params([fixture_id], arms=[{"arm_id": "a"}], repeats=1))
    assert job.status.value == "succeeded"
    assert any(c["role"] == "investigator" for c in mock_provider.calls), "the cell ran"
    assert not [c for c in mock_provider.calls if SELECT_MARKER in json.dumps(c["messages"])]
    assert _selection_rows(app_state.es) == []
    assert report_of(app_state, job)["runbooks"]["selection"] == {"method": "ai_shortlist", "model_calls": False}


@pytest.mark.asyncio
@pytest.mark.usefixtures("scored_available")
async def test_replay_metadata_records_method(app_state, mock_provider, tmp_path) -> None:
    app_state.secrets.jobs_artifact_dir = str(tmp_path)
    await quiet(app_state)
    await seed_corpus(app_state)
    prefs = app_state.prefs
    await app_state.update_prefs(prefs.model_copy(update={"runbooks": prefs.runbooks.model_copy(update={
        "selection": prefs.runbooks.selection.model_copy(update={"mode": "scored"})})}))
    fixture_id = await capture(app_state, ip="203.0.113.122")
    job = await run_replay(app_state, replay_params([fixture_id], arms=[{"arm_id": "a"}], repeats=1))
    assert job.status.value == "succeeded"
    assert report_of(app_state, job)["runbooks"]["selection"] == {"method": "scored", "model_calls": False}
