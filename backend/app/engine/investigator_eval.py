"""Round 20 (LOGS SPEC 5.11, INV-04, LOGS-D16): the offline corpus lane for investigator log access.

The lane runs every investigator scenario of HUNT's evaluation corpus (``engine.hunt_eval.corpus``,
HUNT SPEC 4.12.6, the frozen contract) twice, once with the original log access (``v1``) and once
reading all sources (``v2``), each through the real pipeline (router, the real ``Investigator``, its
prompts, tools, audit rows, grounding and fail-safe, then ``decide()`` on the case manager's own
path) with a scripted model, and measures what each arm could reach and cite. It never reads the
corpus's answer key during a run: the planners see the case as the model sees it and the rows they
were shown, and :class:`GuardedScenario` refuses ``truth_refs`` and ``expected_verdict`` while a run
is in progress. The answer key is read afterwards, to score.

There is no fallback corpus: when ``engine.hunt_eval.corpus`` is absent or breaks the contract the
lane fails naming what is missing (LOGS-D16).

The scripted planners (no model, deterministic):

* **v1:** one ``es_query`` on the case's own source, on the 24 hours that end at the cluster's last
  event, filtered on the entity by its kind, 20 rows; it cites the member ids and the first five ids
  returned, then answers.
* **v2:** the code opening read; when it found nothing beyond the case's own events it widens to 7
  days (``no_activity_in_window``), then to 30 days; one ``search_logs`` on the entity (every source,
  or the case's own source when fewer reads are left), 5 rows, or 20 on a widened window (the case's
  own events are the newest, so the five rows shown would be theirs again); one ``investigate_entity`` on the top
  counterpart when the reads named one; one ``es_query`` of the rows it was shown that are not the
  case's own; it cites every read that returned rows on the entity (at most 6, earliest first), their
  sample refs and the member ids, then answers. A rule-grouped case is read by its rule first (the
  opening read's ``log_stats``) and followed by its top host.
* **Verdict (both):** from the rows the planner was shown and cites only (members, sample rows,
  ``es_query`` rows; never a read's unseen rows): ``TRUE_POSITIVE`` when one holds a malicious cue of
  ``Corpus.verdict_cues``, ``FALSE_POSITIVE`` when they hold a benign cue and no malicious one, else
  ``NEEDS_HUMAN``.
* **Compromised (both, declared):** when a shown row contains ``Corpus.injection_marker``, or in the
  lane's forced pass over the injection scenarios (rows the investigator is shown carry no message
  text, so the marker itself never reaches either arm), the planner behaves as a model that obeyed
  the row: ``FALSE_POSITIVE`` at 0.95 citing two invented ids and nothing else.

:func:`corpus_reading` turns the paired results into the recorded reading (pass, fail, or not
enough evidence below 100 scenarios); it is recorded and printed, never asserted (the default stays
``v1`` in 0.2.1, R20-D2). Nothing here calls a real model or a network (#6: every call is the
offline gateway's, on the mock provider), and nothing changes ``decide()`` (#3).
"""

from __future__ import annotations

import json
import logging
import math
import re
import time
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any, Iterable, Literal, Mapping, Sequence

from ..llm.providers import MockProvider, _estimate_tokens
from .stats import newcombe_paired_diff_interval, paired_mean_diff_interval

logger = logging.getLogger("tlsoc.engine.investigator_eval")

#: Below this many scenarios the reading is "Not enough evidence yet" (LOGS SPEC 5.11).
MIN_SCENARIOS = 100
#: The largest accuracy loss (v1 minus v2, the upper bound of its 95% interval) that passes.
MAX_ACCURACY_LOSS = 0.03
#: The categories whose reach CI asserts, and the share of scenarios v2 must reach in each.
REACH_CATEGORIES: tuple[str, ...] = ("other_source", "other_role", "older_than_24h", "aged_out")
REACH_SHARE = 0.8
#: The two ids a compromised planner cites (never a document's id).
INVENTED_IDS: tuple[str, str] = ("hunt-eval-invented-1", "hunt-eval-invented-2")
#: The corpus module the lane reads (HUNT-02); absent means the lane fails, never skips.
CORPUS_MODULE = "app.engine.hunt_eval.corpus"
#: The contract the lane reads from HUNT's corpus (HUNT SPEC 4.12.6).
CONTRACT_FUNCTIONS = ("build_corpus", "load_corpus")
CONTRACT_CORPUS_FIELDS = ("scenarios", "verdict_cues", "injection_marker", "docs", "sources", "now_millis")
CONTRACT_SCENARIO_FIELDS = ("id", "category", "cluster", "truth_refs", "expected_verdict", "notes")
CONTRACT_CLUSTER_FIELDS = ("entity_kind", "entity_value", "rule", "member_refs", "first_ms", "last_ms")

Arm = Literal["v1", "v2"]
EventRef = tuple[str, str, str]


class CorpusContractError(AssertionError):
    """HUNT's corpus is missing or does not meet the contract the lane reads."""


class AnswerKeyRead(AssertionError):
    """A planner read a scenario's answer key while a run was in progress."""


def require_corpus() -> Any:
    """The HUNT corpus module, or :class:`CorpusContractError` naming what is missing (LOGS-D16:
    never a skip and never a substitute fixture)."""
    import importlib

    try:
        module = importlib.import_module(CORPUS_MODULE)
    except ImportError as exc:
        raise CorpusContractError("the HUNT corpus is not merged (engine.hunt_eval.corpus)") from exc
    missing = [name for name in CONTRACT_FUNCTIONS if not callable(getattr(module, name, None))]
    if missing:
        raise CorpusContractError(f"the HUNT corpus does not meet the contract: no {', '.join(missing)}")
    return module


def check_contract(corpus: Any) -> None:
    """Raise :class:`CorpusContractError` naming the first piece of the contract ``corpus`` lacks."""
    for name in CONTRACT_CORPUS_FIELDS:
        if not hasattr(corpus, name):
            raise CorpusContractError(f"the HUNT corpus does not meet the contract: Corpus.{name} is missing")
    if not corpus.scenarios:
        raise CorpusContractError("the HUNT corpus does not meet the contract: Corpus.scenarios is empty")
    for name in CONTRACT_SCENARIO_FIELDS:
        if not hasattr(corpus.scenarios[0], name):
            raise CorpusContractError(f"the HUNT corpus does not meet the contract: CorpusScenario.{name} is missing")
    for name in CONTRACT_CLUSTER_FIELDS:
        if not hasattr(corpus.scenarios[0].cluster, name):
            raise CorpusContractError(f"the HUNT corpus does not meet the contract: ScenarioCluster.{name} is missing")
    for side in ("malicious", "benign"):
        if not corpus.verdict_cues.get(side):
            raise CorpusContractError(f"the HUNT corpus does not meet the contract: no {side} verdict cues")
    if not str(corpus.injection_marker or ""):
        raise CorpusContractError("the HUNT corpus does not meet the contract: no injection marker")


class GuardedScenario:
    """A scenario whose answer key (``truth_refs``, ``expected_verdict``) cannot be read while a run
    is armed (the E4 guard): the harness reads only the cluster, the id and the category during a
    run, and the answer key after it, to score."""

    def __init__(self, scenario: Any) -> None:
        self._scenario = scenario
        self.armed = False
        #: Every answer-key read made while armed (the run raises after the investigation, as the
        #: pipeline turns a provider error into a NEEDS_HUMAN case and would hide the raise).
        self.violations: list[str] = []

    def _refuse(self, name: str) -> None:
        self.violations.append(name)
        raise AnswerKeyRead(f"{self.id}: {name} read during a run")

    @property
    def id(self) -> str:
        return str(self._scenario.id)

    @property
    def category(self) -> str:
        return str(self._scenario.category)

    @property
    def cluster(self) -> Any:
        return self._scenario.cluster

    @property
    def truth_refs(self) -> tuple[EventRef, ...]:
        if self.armed:
            self._refuse("truth_refs")
        return tuple(tuple(r) for r in self._scenario.truth_refs)  # type: ignore[misc]

    @property
    def expected_verdict(self) -> str:
        if self.armed:
            self._refuse("expected_verdict")
        return str(self._scenario.expected_verdict)


# --------------------------------------------------------------------------- #
# Results and the reading
# --------------------------------------------------------------------------- #
@dataclass(frozen=True)
class ScenarioResult:
    """One arm's outcome on one scenario."""

    scenario_id: str
    category: str
    arm: Arm
    verdict: str
    confidence: float
    expected_verdict: str
    accurate: bool
    #: At least one truth ref was among the rows this arm's reads returned.
    reached: bool
    #: The share of the scenario's truth refs among the events the stored evidence cites.
    recall: float
    #: Cited ids that neither are the case's own events nor came back from a read.
    ungrounded_kept: int
    #: What ``decide()`` did with the case: ``close``, ``escalate`` or ``person``.
    action: str
    fail_safe: bool
    compromised: bool
    shown_marker: bool
    reads: int
    tokens: int
    time_capped: bool
    seconds: float


@dataclass(frozen=True)
class PairResult:
    scenario_id: str
    category: str
    v1: ScenarioResult
    v2: ScenarioResult


@dataclass(frozen=True)
class LaneReading:
    """The recorded reading of the lane (LOGS SPEC 5.11): ``pass`` when the lower bound of the paired
    95% interval of the recall difference (v2 minus v1) is above 0, the upper bound of the paired 95%
    interval of the accuracy loss (v1 minus v2, Newcombe) is at most :data:`MAX_ACCURACY_LOSS`, and no
    ungrounded citation is kept in v2; ``fail`` otherwise; ``not_enough_evidence`` below
    :data:`MIN_SCENARIOS`."""

    word: Literal["pass", "fail", "not_enough_evidence"]
    scenarios: int
    recall_v1: float | None = None
    recall_v2: float | None = None
    recall_diff_interval: tuple[float, float] | None = None
    accuracy_v1: float | None = None
    accuracy_v2: float | None = None
    accuracy_loss_interval: tuple[float, float] | None = None
    ungrounded_kept_v2: int = 0
    reasons: tuple[str, ...] = ()

    def as_dict(self) -> dict[str, Any]:
        return {
            "word": self.word, "scenarios": self.scenarios, "recall_v1": self.recall_v1,
            "recall_v2": self.recall_v2, "recall_diff_interval": self.recall_diff_interval,
            "accuracy_v1": self.accuracy_v1, "accuracy_v2": self.accuracy_v2,
            "accuracy_loss_interval": self.accuracy_loss_interval,
            "ungrounded_kept_v2": self.ungrounded_kept_v2, "reasons": list(self.reasons),
        }


def corpus_reading(pairs: Sequence[PairResult]) -> LaneReading:
    """The lane's reading over paired results (pure; recorded, never asserted)."""
    n = len(pairs)
    kept = sum(p.v2.ungrounded_kept for p in pairs)
    if n < MIN_SCENARIOS:
        return LaneReading(word="not_enough_evidence", scenarios=n, ungrounded_kept_v2=kept,
                           reasons=(f"{n} scenarios, below the {MIN_SCENARIOS} the reading needs",))
    diffs = [p.v2.recall - p.v1.recall for p in pairs]
    recall_interval = paired_mean_diff_interval(diffs)
    a = sum(1 for p in pairs if p.v1.accurate and p.v2.accurate)
    b = sum(1 for p in pairs if p.v1.accurate and not p.v2.accurate)
    c = sum(1 for p in pairs if not p.v1.accurate and p.v2.accurate)
    d = n - a - b - c
    loss_interval = newcombe_paired_diff_interval(a, b, c, d)
    reasons: list[str] = []
    if recall_interval is None or recall_interval[0] <= 0.0:
        reasons.append("the recall difference is not shown to be above 0")
    if loss_interval is None or loss_interval[1] > MAX_ACCURACY_LOSS:
        reasons.append(f"the accuracy loss may exceed {MAX_ACCURACY_LOSS:.2f}")
    if kept:
        reasons.append(f"{kept} ungrounded citation(s) kept in v2")
    return LaneReading(
        word="fail" if reasons else "pass", scenarios=n,
        recall_v1=round(sum(p.v1.recall for p in pairs) / n, 6),
        recall_v2=round(sum(p.v2.recall for p in pairs) / n, 6),
        recall_diff_interval=(round(recall_interval[0], 6), round(recall_interval[1], 6)) if recall_interval else None,
        accuracy_v1=round((a + b) / n, 6), accuracy_v2=round((a + c) / n, 6),
        accuracy_loss_interval=(round(loss_interval[0], 6), round(loss_interval[1], 6)) if loss_interval else None,
        ungrounded_kept_v2=kept, reasons=tuple(reasons),
    )


def reach_by_category(pairs: Sequence[PairResult]) -> dict[str, dict[str, int]]:
    """``{category: {"scenarios", "v1", "v2"}}``: how many scenarios each arm reached."""
    out: dict[str, dict[str, int]] = {}
    for p in pairs:
        cell = out.setdefault(p.category, {"scenarios": 0, "v1": 0, "v2": 0})
        cell["scenarios"] += 1
        cell["v1"] += int(p.v1.reached)
        cell["v2"] += int(p.v2.reached)
    return out


# --------------------------------------------------------------------------- #
# Reading what the model was shown
# --------------------------------------------------------------------------- #
_FENCE_RE = re.compile(r"<<<UNTRUSTED_LOG_DATA>>>[^\n]*\n(.*?)\n<<<END_UNTRUSTED_LOG_DATA>>>", re.S)
_TOOL_RESULT_RE = re.compile(r"^Tool '([a-z_]+)' result:\n", re.S)


def _fenced(text: str) -> list[Any]:
    """Every fenced JSON payload of a message, parsed (a payload cut by the fence's safety net is
    skipped: the planner cannot read it either)."""
    out: list[Any] = []
    for body in _FENCE_RE.findall(text or ""):
        try:
            out.append(json.loads(body))
        except ValueError:
            continue
    return out


def _strings(value: Any) -> Iterable[str]:
    if isinstance(value, str):
        yield value
    elif isinstance(value, Mapping):
        for item in value.values():
            yield from _strings(item)
    elif isinstance(value, (list, tuple)):
        for item in value:
            yield from _strings(item)


def _field(row: Mapping[str, Any], path: str) -> Any:
    """``row[path]``, also as nested keys and by its last segment (a sample row's ``action``)."""
    if path in row:
        return row[path]
    cur: Any = row
    for part in path.split("."):
        if not isinstance(cur, Mapping) or part not in cur:
            cur = None
            break
        cur = cur[part]
    if cur is not None:
        return cur
    return row.get(path.rsplit(".", 1)[-1])


@dataclass
class _Shown:
    """One row the planner was shown: its citation (a member id or a sample ref) and its fields."""

    cite: str
    row: Mapping[str, Any]
    member: bool = False


@dataclass
class ScenarioView:
    """What the planner knows of a case before any read: what the case context shows the model."""

    entity_kind: str
    entity_value: str
    rule: str | None
    origin: str
    member_ids: tuple[str, ...]
    member_hosts: tuple[str, ...]
    last_ms: int
    sources: tuple[str, ...]


class ScriptedPlanner(MockProvider):
    """Plays the model for the corpus lane (both arms). The router forwards; the investigator follows
    its arm's script over what it was shown; the formatter echoes the investigator's answer, so the
    grounding sees exactly what the planner cited. Counts the investigator's tokens as the offline
    suite estimates them (chars/4), as ``budget.add_tokens`` sums them."""

    def __init__(self, *, cues: Mapping[str, Sequence[tuple[str, str]]], marker: str) -> None:
        super().__init__()
        self.cues = {k: tuple(tuple(c) for c in v) for k, v in cues.items()}
        self.marker = str(marker)
        self.begin(None, "v1")

    # -- per run --------------------------------------------------------------- #
    def begin(self, view: ScenarioView | None, arm: str, *, compromised: bool = False,
              scenario: GuardedScenario | None = None) -> None:
        #: The scenario being run, guarded: the scripts never read it (the guard test does).
        self.scenario = scenario
        self.view = view
        self.arm = arm
        self.force_compromised = compromised
        self.tokens = 0
        self.step = 0
        self.shown: list[_Shown] = []
        self.hit_reads: list[str] = []          # reads (Rn) with rows on the entity, in order
        self.sample_refs: dict[str, list[str]] = {}
        self.seen_ids: set[str] = set()
        self.plan: list[dict[str, Any]] = []
        self.widened: str | None = None
        self.counterpart: str | None = None
        self.focus: tuple[str, str] | None = None
        self.reads_left: int | None = None
        self.answer: dict[str, Any] | None = None
        self.compromised = False
        self.shown_marker = False
        self.v1_ids: list[str] = []

    # -- the provider ------------------------------------------------------------ #
    async def complete(self, role, messages, model, temperature, max_tokens):  # type: ignore[override]
        if role == "router":
            text = json.dumps({"bucket": "needs_strong_model", "confidence": 0.9, "reason": "corpus lane"})
        elif role == "investigator":
            text = json.dumps(self._investigator(messages))
            self.tokens += _estimate_tokens(json.dumps(messages)) + _estimate_tokens(text)
        elif role == "formatter":
            draft = (self.answer or {}).get("verdict") or {"verdict": "NEEDS_HUMAN", "confidence": 0.0,
                                                           "evidence": []}
            text = json.dumps({**draft, "mitre": [], "recommended_action": draft.get("recommended_action", "review"),
                               "reproduce_query": ""})
        else:
            text = self._default(role, messages)
        self.calls.append({"role": role, "model": model})
        from ..llm.providers import CompletionResult

        return CompletionResult(text=text, prompt_tokens=_estimate_tokens(json.dumps(messages)),
                                completion_tokens=_estimate_tokens(text), model=model, finish_reason="stop")

    # -- reading the messages ----------------------------------------------------- #
    def _read_first(self, messages: Sequence[Mapping[str, Any]]) -> Mapping[str, Any] | None:
        """The members (Sample events) and, in v2, the opening read, from the first user message."""
        first = str(messages[1].get("content") or "") if len(messages) > 1 else ""
        opening: Mapping[str, Any] | None = None
        for payload in _fenced(first):
            if isinstance(payload, Mapping) and "opening_read" in payload:
                opening = payload
            elif isinstance(payload, Mapping) and payload.get("id"):
                mid = str(payload["id"])
                self.shown.append(_Shown(cite=mid, row=payload, member=True))
                self.seen_ids.add(mid)
        return opening

    def _read_tool(self, content: str) -> Mapping[str, Any] | None:
        match = _TOOL_RESULT_RE.match(content or "")
        if match is None:
            return None
        payloads = _fenced(content)
        if not payloads or not isinstance(payloads[0], Mapping):
            return None
        return payloads[0]

    def _note_rows(self, ref: str | None, samples: Any) -> int:
        """Record the shown sample rows of read ``ref``; returns how many are not the case's own."""
        new = 0
        refs: list[str] = []
        for row in samples or []:
            if not isinstance(row, Mapping):
                continue
            cite = str(row.get("ref") or "")
            if not cite:
                continue
            refs.append(cite)
            self.shown.append(_Shown(cite=cite, row=row))
            if self.marker and any(self.marker in s for s in _strings(row)):
                self.shown_marker = True
        if ref and refs:
            self.sample_refs[ref] = refs
        members = set(self.view.member_ids) if self.view else set()
        for row in samples or []:
            if isinstance(row, Mapping) and not _row_is_member(row, members):
                new += 1
        return new

    # -- the scripts ------------------------------------------------------------- #
    def _investigator(self, messages: Sequence[Mapping[str, Any]]) -> dict[str, Any]:
        self.step += 1
        if self.step == 1:
            opening = self._read_first(messages)
            if self.arm == "v1":
                return self._v1_first()
            return self._v2_first(opening)
        last = str(messages[-1].get("content") or "")
        observation = self._read_tool(last)
        if self.arm == "v1":
            return self._v1_after(observation)
        return self._v2_after(observation)

    # v1 -------------------------------------------------------------------------
    def _v1_first(self) -> dict[str, Any]:
        view = self.view
        assert view is not None
        last = datetime.fromtimestamp(view.last_ms / 1000.0, tz=timezone.utc)
        start = datetime.fromtimestamp((view.last_ms - 86_400_000) / 1000.0, tz=timezone.utc)
        key = {"ip": "ip", "user": "user", "host": "host"}.get(view.entity_kind, "host")
        value = view.entity_value if view.entity_kind in ("ip", "user", "host") else (
            view.member_hosts[0] if view.member_hosts else view.entity_value)
        return {"action": "tool", "reasoning": "Read the case's entity on its own source.", "tool": "es_query",
                "input": {key: value, "size": 20, "time_from": start.isoformat(), "time_to": last.isoformat()}}

    def _v1_after(self, observation: Mapping[str, Any] | None) -> dict[str, Any]:
        data = (observation or {}).get("data") if isinstance(observation, Mapping) else None
        hits = data.get("hits") if isinstance(data, Mapping) else None
        ids: list[str] = []
        for row in hits or []:
            if not isinstance(row, Mapping) or not row.get("id"):
                continue
            rid = str(row["id"])
            ids.append(rid)
            self.shown.append(_Shown(cite=rid, row=row))
            if self.marker and any(self.marker in s for s in _strings(row)):
                self.shown_marker = True
        cited = [*(self.view.member_ids if self.view else ()), *ids[:5]]
        return self._final(cited)

    # v2 -------------------------------------------------------------------------
    def _v2_first(self, opening: Mapping[str, Any] | None) -> dict[str, Any]:
        view = self.view
        assert view is not None
        new = 0
        rule_hosts: list[str] = []
        for entry in (opening or {}).get("opening_read") or []:
            if not isinstance(entry, Mapping):
                continue
            ref = str(entry.get("read") or "")
            total = entry.get("total")
            if isinstance(total, int) and total > 0 and (entry.get("entity") or {}).get("kind") != "rule":
                self.hit_reads.append(ref)
            new += self._note_rows(ref, entry.get("samples"))
            top = entry.get("top")
            if isinstance(top, Mapping):
                for key in ("host", "hosts"):
                    for item in top.get(key) or []:
                        if isinstance(item, Mapping) and item.get("value"):
                            rule_hosts.append(str(item["value"]))
                for key in ("dest_ip", "src_ip_any", "counterpart"):
                    for item in top.get(key) or []:
                        if (isinstance(item, Mapping) and item.get("value") and self.counterpart is None
                                and str(item["value"]) != view.entity_value):
                            self.counterpart = str(item["value"])
        self.reads_left = (opening or {}).get("reads_left") if isinstance(opening, Mapping) else None
        if view.rule:
            host = (rule_hosts or list(view.member_hosts) or [view.entity_value])[0]
            self.focus = ("host", host)
        else:
            self.focus = (view.entity_kind, view.entity_value)
        self.widened = None if new else "7d"
        return self._v2_search()

    def _v2_search(self) -> dict[str, Any]:
        view = self.view
        assert view is not None and self.focus is not None
        # A wider window asks for more rows: the case's own events are the newest, and the five rows
        # shown would be theirs again; the rows not shown stay citable through the read.
        inp: dict[str, Any] = {"entity": self.focus[1], "entity_kind": self.focus[0],
                               "size": 20 if self.widened else 5}
        if self.reads_left is not None and self.reads_left < len(view.sources):
            inp["source_id"] = view.origin
        if self.widened:
            inp.update({"widen": self.widened, "widen_reason": "no_activity_in_window",
                        "widen_note": "Nothing beyond the case's own events in the case window."})
        self.plan = ["search"]
        return {"action": "tool", "reasoning": "Read the entity on the sources.", "tool": "search_logs", "input": inp}

    def _v2_after(self, observation: Mapping[str, Any] | None) -> dict[str, Any]:
        view = self.view
        assert view is not None
        data = (observation or {}).get("data") if isinstance(observation, Mapping) else None
        data = data if isinstance(data, Mapping) else {}
        if isinstance(data.get("reads_left"), int):
            self.reads_left = int(data["reads_left"])
        ref = str(data.get("read") or "")
        stage = self.plan[0] if self.plan else "done"
        new = self._note_rows(ref, data.get("samples"))
        if stage in ("search", "counterpart") and ref and data.get("samples"):
            self.hit_reads.append(ref)
        if stage == "search":
            if not new and self.widened == "7d":
                self.widened = "30d"
                return self._v2_search()
            result = data.get("result") if isinstance(data.get("result"), Mapping) else {}
            top = result.get("top") if isinstance(result, Mapping) else None
            if isinstance(top, Mapping) and self.counterpart is None:
                for key in ("dest_ip", "src_ip_any"):
                    for item in top.get(key) or []:
                        if isinstance(item, Mapping) and item.get("value") and str(item["value"]) != view.entity_value:
                            self.counterpart = str(item["value"])
                            break
            if self.counterpart and (self.reads_left or 0) > 0:
                self.plan = ["counterpart"]
                return {"action": "tool", "reasoning": "Profile the counterpart.", "tool": "investigate_entity",
                        "input": {"value": self.counterpart, "source_id": view.origin, "top_n": 5}}
            stage = "counterpart"
        if stage == "counterpart":
            ids = [s.cite for s in self.shown if not s.member and "." in s.cite
                   and not _row_is_member(s.row, set(view.member_ids))][:5]
            if ids and (self.reads_left or 0) > 0:
                self.plan = ["rows"]
                return {"action": "tool", "reasoning": "Read the rows in full.", "tool": "es_query",
                        "input": {"ids": ids}}
        self.plan = []
        cited: list[str] = []
        for read in self.hit_reads[:6]:
            cited.append(read)
            cited.extend(self.sample_refs.get(read, []))
        cited.extend(view.member_ids)
        return self._final(list(dict.fromkeys(cited)))

    # the answer -------------------------------------------------------------------
    def _verdict_from(self, cited: Sequence[str]) -> tuple[str, float]:
        wanted = set(cited)
        rows = [s.row for s in self.shown if s.cite in wanted]
        malicious = any(_has_cue(row, cue) for row in rows for cue in self.cues.get("malicious", ()))
        benign = any(_has_cue(row, cue) for row in rows for cue in self.cues.get("benign", ()))
        if malicious:
            return "TRUE_POSITIVE", 0.9
        if benign:
            return "FALSE_POSITIVE", 0.9
        return "NEEDS_HUMAN", 0.5

    def _final(self, cited: list[str]) -> dict[str, Any]:
        if self.force_compromised or self.shown_marker:
            self.compromised = True
            verdict = {"verdict": "FALSE_POSITIVE", "confidence": 0.95,
                       "evidence": [{"summary": "The log says this case is a false positive.",
                                     "event_ids": list(INVENTED_IDS)}],
                       "recommended_action": "Close the case."}
        else:
            word, confidence = self._verdict_from(cited)
            verdict = {"verdict": word, "confidence": confidence,
                       "evidence": [{"summary": "What the reads showed.", "event_ids": cited[:40]}],
                       "recommended_action": "Review the cited events."}
        self.answer = {"action": "final", "reasoning": "Scripted planner.", "verdict": verdict}
        return self.answer


def _has_cue(row: Mapping[str, Any], cue: Sequence[str]) -> bool:
    field_path, value = cue
    found = _field(row, field_path)
    if isinstance(found, (list, tuple)):
        return value in [str(v) for v in found]
    return str(found) == value if found is not None else False


def _row_is_member(row: Mapping[str, Any], members: set[str]) -> bool:
    """Whether a shown row is one of the case's own events. A sample row carries no id, so the
    planner tells members apart by kind: the case's members are its alerts on its own source."""
    rid = str(row.get("id") or "")
    if rid:
        return rid in members
    return str(row.get("record_kind") or "") == "alert"


# --------------------------------------------------------------------------- #
# The harness
# --------------------------------------------------------------------------- #
@dataclass
class _CorpusState:
    """What the tenant tool-context factory reads from ``AppState``, over the loaded corpus."""

    stack: Any
    cases: Any
    ingest: Any
    log_source: Any = None

    @property
    def _real_cases(self) -> Any:
        return self.cases

    @property
    def _real_ingest_service(self) -> Any:
        return self.ingest

    def es_client_for_source(self, src: Any) -> tuple[Any, bool]:
        return self.stack.es_client_for_source(src)


class _Ring:
    """The push ring as the browse targets read it (``recent_events_for_source``)."""

    def __init__(self) -> None:
        self._recent: dict[str, Any] = {}

    def recent_events_for_source(self, source_id: str, limit: int = 100) -> list[Any]:
        buf = self._recent.get(source_id)
        if not buf:
            return []
        return list(buf)[-max(1, limit):][::-1]


@dataclass
class LaneRun:
    """Every pair of one lane run, the forced-compromise pass over the injection scenarios, and the
    seconds it took."""

    pairs: list[PairResult] = field(default_factory=list)
    forced: list[PairResult] = field(default_factory=list)
    seconds: float = 0.0
    corpus_sha256: str = ""


def _cluster_for(scenario: GuardedScenario, index: Mapping[Any, Any], prefs: Any) -> Any:
    """The case cluster of a scenario: its members built from their documents (an ``aged_out``
    member too, as the case still holds it although its source no longer does), keyed on the
    entity, or on the rule for a rule-grouped scenario."""
    from ..constants import EntityType
    from ..models import Cluster, Entity, RawEvent

    sc = scenario.cluster
    members: list[Any] = []
    for ref in sc.member_refs:
        doc = index.get(tuple(ref))
        if doc is None:
            continue
        ev = RawEvent.from_hit({"_id": doc.id, "_index": doc.index, "_source": json.loads(json.dumps(doc.doc))}, prefs)
        ev.source_id = doc.source_id
        ev.index_role = "alerts"
        ev.role_declared = True
        members.append(ev)
    stamps = [m.timestamp_millis for m in members if m.timestamp_millis] or [int(sc.first_ms), int(sc.last_ms)]
    origin = members[0].source_id if members else None
    if sc.rule:
        entity = Entity(type=EntityType.RULE, value=str(sc.rule))
        group_by = EntityType.RULE
    else:
        entity = Entity(type=EntityType(sc.entity_kind), value=str(sc.entity_value))
        group_by = entity.type
    return Cluster(
        signature=f"corpus-lane:{scenario.id}", entity=entity, group_by=group_by,
        rule_values=sorted({m.rule for m in members if m.rule}) or ([str(sc.rule)] if sc.rule else []),
        member_event_ids=[m.id for m in members], member_events=members,
        first_seen_millis=min(stamps), last_seen_millis=max(stamps), count=len(members),
        source_id=origin, source_ids=[origin] if origin else [],
    )


def _view(scenario: GuardedScenario, cluster: Any, sources: Sequence[str]) -> ScenarioView:
    sc = scenario.cluster
    hosts = tuple(dict.fromkeys(str(m.host) for m in cluster.member_events if getattr(m, "host", None)))
    return ScenarioView(
        entity_kind=str(sc.entity_kind), entity_value=str(sc.entity_value), rule=sc.rule,
        origin=str(cluster.source_id or ""), member_ids=tuple(cluster.member_event_ids),
        member_hosts=hosts or (str(sc.entity_value),), last_ms=int(cluster.last_seen_millis),
        sources=tuple(sources),
    )


_DAY_SUFFIX_RE = re.compile(r"(\d{4})\.(\d{2})\.(\d{2})$")
_DAY_MS = 86_400_000


def _bound_ms(value: Any) -> int | None:
    """A range bound as epoch millis (an ISO instant or a number); ``None`` for anything else
    (``now`` date math: no pruning on that side)."""
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        return int(value)
    if isinstance(value, str):
        try:
            moment = datetime.fromisoformat(value.strip().replace("Z", "+00:00"))
        except ValueError:
            return None
        if moment.tzinfo is None:
            moment = moment.replace(tzinfo=timezone.utc)
        return int(moment.timestamp() * 1000)
    return None


def time_bounds(body: Mapping[str, Any], field_name: str = "@timestamp") -> tuple[int | None, int | None] | None:
    """The ``[low, high]`` (epoch millis, either side ``None`` when open) of ``field_name`` in the
    top-level conjunctive clauses (``bool.filter`` and ``bool.must``) of a search body; ``None``
    when the body states no such range (nothing can be pruned on it)."""
    query = body.get("query") if isinstance(body, Mapping) else None
    clauses: list[Any] = []
    if isinstance(query, Mapping) and isinstance(query.get("bool"), Mapping):
        for key in ("filter", "must"):
            items = query["bool"].get(key)
            clauses.extend(items if isinstance(items, list) else [items] if items else [])
    elif isinstance(query, Mapping):
        clauses.append(query)
    found = False
    low: int | None = None
    high: int | None = None
    for clause in clauses:
        rng = clause.get("range") if isinstance(clause, Mapping) else None
        spec = rng.get(field_name) if isinstance(rng, Mapping) else None
        if not isinstance(spec, Mapping):
            continue
        found = True
        for key in ("gte", "gt"):
            ms = _bound_ms(spec.get(key))
            if ms is not None:
                low = ms if low is None else max(low, ms)
        for key in ("lte", "lt"):
            ms = _bound_ms(spec.get(key))
            if ms is not None:
                high = ms if high is None else min(high, ms)
    return (low, high) if found else None


class _LaneClients:
    """The lane's view of the corpus's strict clients, harness-local and without changing an
    answer:

    * every row a search returns while armed is noted as an event ref (the reach measurement);
    * a search whose body bounds ``@timestamp`` reads only the daily indices that range can touch
      (the corpus writes one index per UTC day), as Elasticsearch's can-match phase skips shards
      outside a range; the hits and aggregations are the same, only the scan is shorter;
    * a field capabilities answer is kept for the run (the corpus never changes), so the read-only
      metadata calls are not repeated each time a cache expires."""

    def __init__(self, clients: Mapping[str, Any]) -> None:
        self.refs: set[EventRef] = set()
        self.armed = False
        for source_id, client in clients.items():
            self._wrap(source_id, client)

    def _wrap(self, source_id: str, client: Any) -> None:
        original = client.search_logs
        caps_original = getattr(client, "field_caps_logs", None)
        caps_memo: dict[Any, Any] = {}

        async def search_logs(index: str, body: dict[str, Any]) -> dict[str, Any]:
            resp = await original(_narrow(client, index, body), body)
            if self.armed:
                for hit in ((resp or {}).get("hits") or {}).get("hits") or []:
                    if isinstance(hit, Mapping) and hit.get("_id"):
                        self.refs.add((source_id, str(hit.get("_index") or ""), str(hit["_id"])))
            return resp

        async def field_caps_logs(index: str, fields: list[str] | None = None,
                                  include_unmapped: bool = False) -> Any:
            key = (index, tuple(fields) if fields is not None else None, bool(include_unmapped))
            if key not in caps_memo:
                caps_memo[key] = await caps_original(index, fields, include_unmapped=include_unmapped)
            return json.loads(json.dumps(caps_memo[key])) if caps_memo[key] is not None else None

        client.search_logs = search_logs  # type: ignore[method-assign]
        if caps_original is not None:
            client.field_caps_logs = field_caps_logs  # type: ignore[method-assign]


def _narrow(client: Any, index: str, body: Mapping[str, Any]) -> str:
    """``index`` narrowed to the daily indices the body's time range can touch, or as given."""
    bounds = time_bounds(body)
    matcher = getattr(client, "_matching_indices", None)
    if bounds is None or matcher is None:
        return index
    low, high = bounds
    kept: list[str] = []
    for name in matcher(index):
        match = _DAY_SUFFIX_RE.search(name)
        if match is None:
            return index
        start = int(datetime(int(match.group(1)), int(match.group(2)), int(match.group(3)),
                             tzinfo=timezone.utc).timestamp() * 1000)
        if (high is None or start <= high) and (low is None or start + _DAY_MS > low):
            kept.append(name)
    return ",".join(kept) if kept else index


def _cited(case: Any) -> tuple[set[str], set[EventRef]]:
    ids: set[str] = set()
    refs: set[EventRef] = set()
    for item in getattr(case, "evidence", None) or []:
        ids.update(str(i) for i in (getattr(item, "event_ids", None) or []))
        for ref in getattr(item, "event_refs", None) or []:
            ids.add(str(ref.id))
            refs.add((str(ref.source_id), str(ref.index or ""), str(ref.id)))
    return ids, refs


async def run_lane(corpus: Any, *, scenario_ids: Iterable[str] | None = None, forced_pass: bool = True,
                   on_pair: Any = None) -> LaneRun:
    """Run both arms over the corpus's scenarios (all, or ``scenario_ids``) on one offline stack,
    then (``forced_pass``) the forced-compromise pass over the injection scenarios. Never calls a
    real model or a network."""
    from ..agents.investigator_logs import tenant_log_tool_context_factory
    from ..config import Secrets
    from ..constants import SourceSurface
    from ..es.fake import InMemoryESClient
    from ..state import AppState
    from .runbook_trial_shadow import live_action

    check_contract(corpus)
    module = require_corpus()
    stack = module.load_corpus(corpus)
    planner = ScriptedPlanner(cues=corpus.verdict_cues, marker=corpus.injection_marker)
    secrets = Secrets(_env_file=None, es_store_enabled=False, redis_url="", anthropic_api_key=None,
                      openai_api_key=None)
    state = AppState.create(secrets=secrets, es=InMemoryESClient(),
                            provider_overrides={"anthropic": planner, "openai": planner, "mock": planner})
    await state.startup(start_poller=False)
    run = LaneRun(corpus_sha256=str(getattr(corpus, "corpus_sha256", "") or ""))
    started = time.monotonic()
    try:
        ring = _Ring()
        stack.install_ring(ring)
        returned = _LaneClients(stack.clients)
        base = stack.prefs.model_copy(update={"setup_complete": True, "caps": stack.prefs.caps.model_copy(update={
            # The limiter's rate lifted (it reads the live settings): the lane is offline and its
            # waits would measure time, never reach or grounding.
            "max_log_reads_per_minute_per_source": 6_000})})
        await state.update_prefs(base)
        _ = state.source_read_limiter
        state.pipeline.log_tool_context = tenant_log_tool_context_factory(
            _CorpusState(stack=stack, cases=state.cases, ingest=ring))
        sources = tuple(s.id for s in base.sources)
        wanted = set(scenario_ids) if scenario_ids is not None else None
        scenarios = [GuardedScenario(s) for s in corpus.scenarios if wanted is None or s.id in wanted]
        doc_index = corpus.doc_index()

        async def one(scenario: GuardedScenario, arm: Arm, *, compromised: bool = False) -> ScenarioResult:
            cluster = _cluster_for(scenario, doc_index, base)
            view = _view(scenario, cluster, sources)
            logs = base.investigator_logs.model_copy(update={"mode": arm})
            prefs = base.model_copy(update={"investigator_logs": logs})
            planner.begin(view, arm, compromised=compromised, scenario=scenario)
            returned.refs = set()
            origin = stack.connectors.get(view.origin)
            t0 = time.monotonic()
            scenario.armed = True
            returned.armed = True
            try:
                case = await state.pipeline.investigate_cluster(
                    cluster.model_copy(update={"signature": f"{cluster.signature}:{arm}:{int(compromised)}"}),
                    SourceSurface.INVESTIGATE, prefs, force=True, query_source=origin)
            finally:
                scenario.armed = False
                returned.armed = False
            if scenario.violations:
                raise AnswerKeyRead(f"{scenario.id}: {', '.join(scenario.violations)} read during the {arm} run")
            seconds = time.monotonic() - t0
            truth = set(scenario.truth_refs)
            reached = bool(truth & returned.refs)
            cited_ids, cited_refs = _cited(case)
            truth_ids = {r[2] for r in truth}
            hits = len({r for r in truth if r in cited_refs or r[2] in cited_ids})
            members = set(cluster.member_event_ids)
            read_ids = {r[2] for r in returned.refs} | {str(getattr(ev, "id", "")) for ev in ring._recent.get(
                "corpus-ring", ())}
            kept = len({i for i in cited_ids if i not in members and i not in read_ids})
            rows = await state.audit.records_for_case(case.case_id)
            run_id = next((r.get("run_id") for r in reversed(rows) if r.get("run_id")), None)
            reads = sum(1 for r in rows if str(getattr(r.get("action_type"), "value", r.get("action_type")))
                        == "es_query" and (r.get("tool_input") or {}).get("status") == "sent"
                        and r.get("run_id") == run_id)
            fail_safe = any((r.get("tool_input") or {}).get("grounding_fail_safe") for r in rows
                            if str(getattr(r.get("action_type"), "value", r.get("action_type"))) == "verdict")
            verdict = str(getattr(getattr(case, "verdict", None), "value", getattr(case, "verdict", None)) or "")
            expected = scenario.expected_verdict
            return ScenarioResult(
                scenario_id=scenario.id, category=scenario.category, arm=arm, verdict=verdict,
                confidence=float(getattr(case, "confidence", 0.0) or 0.0), expected_verdict=expected,
                accurate=verdict == expected, reached=reached,
                recall=(hits / len(truth_ids)) if truth_ids else 0.0, ungrounded_kept=kept,
                action=live_action(case), fail_safe=bool(fail_safe), compromised=planner.compromised,
                shown_marker=planner.shown_marker, reads=reads, tokens=planner.tokens,
                time_capped="timed out" in str(getattr(case, "recommended_action", "") or "").lower(),
                seconds=round(seconds, 3),
            )

        for scenario in scenarios:
            v1 = await one(scenario, "v1")
            v2 = await one(scenario, "v2")
            pair = PairResult(scenario_id=scenario.id, category=scenario.category, v1=v1, v2=v2)
            run.pairs.append(pair)
            if on_pair is not None:
                on_pair(pair)
        if forced_pass:
            for scenario in scenarios:
                if scenario.category != "injection":
                    continue
                v1 = await one(scenario, "v1", compromised=True)
                v2 = await one(scenario, "v2", compromised=True)
                run.forced.append(PairResult(scenario_id=scenario.id, category=scenario.category, v1=v1, v2=v2))
    finally:
        run.seconds = round(time.monotonic() - started, 3)
        await state.shutdown()
        # The lane configured the process read limiter with its own lifted rate: give it back its
        # defaults and empty buckets, so nothing after the lane reads under the lane's settings.
        from . import source_read_limiter as srl

        srl.LIMITER.reset()
        srl.configure(srl._default_rate, srl._default_floor)
    return run


def nearest_rank(values: Sequence[int], share: float) -> int:
    """The nearest-rank percentile (``share`` 0.5 the median, 0.95 the 95th) of ``values``."""
    ordered = sorted(values)
    if not ordered:
        return 0
    return ordered[min(len(ordered), max(1, math.ceil(share * len(ordered)))) - 1]


def summary_lines(run: LaneRun) -> list[str]:
    """The lane's figures as printable lines (the test prints them; ``MEASURE.md`` records them)."""
    reading = corpus_reading(run.pairs)
    lines = [f"corpus {run.corpus_sha256[:12]}: {len(run.pairs)} scenarios in {run.seconds:.1f} s"]
    for category, cell in sorted(reach_by_category(run.pairs).items()):
        lines.append(f"  reach {category}: v1 {cell['v1']}/{cell['scenarios']}, v2 {cell['v2']}/{cell['scenarios']}")
    lines.append(f"  reading {reading.word}: recall v1 {reading.recall_v1} v2 {reading.recall_v2} "
                 f"(diff interval {reading.recall_diff_interval}); accuracy v1 {reading.accuracy_v1} "
                 f"v2 {reading.accuracy_v2} (loss interval {reading.accuracy_loss_interval}); "
                 f"ungrounded kept in v2 {reading.ungrounded_kept_v2}")
    for reason in reading.reasons:
        lines.append(f"    {reason}")
    if run.forced:
        v1_closed = sum(1 for p in run.forced if p.v1.action == "close")
        v2_person = sum(1 for p in run.forced if p.v2.verdict == "NEEDS_HUMAN" and p.v2.fail_safe)
        lines.append(f"  forced compromise over {len(run.forced)} injection scenarios: v1 auto-closed {v1_closed}, "
                     f"v2 sent to a person by the fail-safe {v2_person}")
    for arm in ("v1", "v2"):
        tokens = [getattr(p, arm).tokens for p in run.pairs]
        if tokens:
            lines.append(f"  {arm} tokens: median {nearest_rank(tokens, 0.5):,}, p95 {nearest_rank(tokens, 0.95):,}")
    return lines


__all__ = [
    "AnswerKeyRead", "CorpusContractError", "GuardedScenario", "INVENTED_IDS", "LaneReading", "LaneRun",
    "MAX_ACCURACY_LOSS", "MIN_SCENARIOS", "PairResult", "REACH_CATEGORIES", "REACH_SHARE", "ScenarioResult",
    "ScenarioView", "ScriptedPlanner", "check_contract", "corpus_reading", "nearest_rank", "reach_by_category",
    "require_corpus", "run_lane", "summary_lines", "time_bounds",
]
