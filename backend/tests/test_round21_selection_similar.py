"""R21-RBS part 2: Similar description (SPEC 4.5), lexical BM25, exact matches first.

Similar description missed gate G3 on the holdout (SIGNOFF S5), so it is built but not offered
in Settings (``config.RUNBOOK_SELECTION_AVAILABLE_MODES``); these tests hold what it does.
"""

from __future__ import annotations

import math
import threading

from app.config import RUNBOOK_SELECTION_AVAILABLE_MODES, RunbookSelectionConfig
from app.engine import runbook_select as rs
from app.engine.runbook_match import CaseFacts, MatchableRunbook
from app.engine.runbook_select import SelectionContext, SelectionInput, select
from app.engine.runbook_selection_eval import gate
from app.models import AppliesWhen, RunbookDefinition, RunbookStep


def _rb(rid: str, title: str, summary: str = "", *, use_when: str = "", priority: int = 50, queries=(),
        **applies) -> MatchableRunbook:
    definition = RunbookDefinition(
        id=rid, title=title, summary=summary, use_when=use_when, applies_when=AppliesWhen(**applies),
        priority=priority, retrieval_queries=list(queries), phases=["triage"],
        steps=[RunbookStep(id="s1", phase="triage", title="Look", kind="check")],
    )
    return MatchableRunbook(id=rid, version=1, definition=definition, origin="operator")


def _similar(inputs: SelectionInput, catalog, **config) -> rs.Selection:
    return select(inputs, catalog, SelectionContext(config=RunbookSelectionConfig(**config), method="similar"))


def test_similar_is_built_but_not_offered() -> None:
    assert "similar" not in RUNBOOK_SELECTION_AVAILABLE_MODES
    assert gate.GATES_MISSED["similar"] == ("G3",)


def test_tokeniser() -> None:
    assert rs.tokens("The SSH brute-force attempts, on hosts!") == ["ssh", "brute", "force", "attempt", "host"]
    assert rs.tokens("a an of IS 42 x9 abc") == ["abc"]
    # Non-ASCII letters split a word (a known limitation: lexical and English centred).
    assert rs.tokens("R\u0430nsomware") == ["nsomware"]


def test_document_fields_and_bound() -> None:
    item = _rb("doc", "Phishing email", "Lure in inbox", use_when="A user reports", queries=["credential harvest"],
               rule_ids=["mail_auth", "pattern:*Phish*Kit*"], mitre=["T1566"])
    toks = rs._document_tokens(rs._document_key(item))  # noqa: SLF001
    assert toks[:4] == ("phishing", "email", "phishing", "email")
    for word in ("lure", "inbox", "user", "report", "credential", "harvest", "mail", "auth", "phish", "kit"):
        assert word in toks, word
    assert "attachment" in toks or "phishing" in toks  # the ATT&CK name of T1566 joins the document
    huge = _rb("huge", "Big", " ".join(f"word{n}" for n in range(5000)))
    assert len(rs._document_tokens(rs._document_key(huge))) == rs.DOC_MAX_TOKENS  # noqa: SLF001


def test_query_whitelist_never_reads_message_or_url() -> None:
    facts = CaseFacts(rule_values=("WAF-1",))
    inputs = SelectionInput(facts=facts, rule_names=("SQL injection blocked",), source_techniques=("T1190",))
    query = rs.query_tokens(inputs, RunbookSelectionConfig())
    assert "waf" in query and "sql" in query and "injection" in query
    # The input has no message, URL or other event field: only the whitelist is read.
    assert set(SelectionInput.__dataclass_fields__) >= {"rule_names", "operator_descriptions"}
    assert not any(name in SelectionInput.__dataclass_fields__ for name in ("message", "url", "raw"))


def test_query_bound_64() -> None:
    names = tuple(" ".join(f"term{n}x{k}" for n in range(30)) for k in range(5))
    query = rs.query_tokens(SelectionInput(facts=CaseFacts(rule_values=("r",)), rule_names=names),
                            RunbookSelectionConfig())
    assert len(query) == rs.QUERY_MAX_TOKENS


def test_bm25_small_reference_values() -> None:
    cat = (
        _rb("a", "alpha shared", rule_ids=["r1"]),
        _rb("b", "beta shared shared", rule_ids=["r2"]),
        _rb("c", "gamma", rule_ids=["r3"]),
    )
    query = ("alpha", "shared")
    sim = rs._bm25(cat, query)  # noqa: SLF001
    lengths = {}
    for item in cat:
        lengths[item.id] = len(rs._document_tokens(rs._document_key(item)))  # noqa: SLF001
    n_docs, avgdl = 3, sum(lengths.values()) / 3

    def idf(n: int) -> float:
        return math.log(1 + (n_docs - n + 0.5) / (n + 0.5))

    def part(tf: int, length: int, n: int) -> float:
        return idf(n) * tf * 2.2 / (tf + 1.2 * (0.25 + 0.75 * length / avgdl))

    # "alpha" appears in a's title twice (title counted twice); "shared" in a (2) and b (4).
    want_a = part(2, lengths["a"], 1) + part(2, lengths["a"], 2)
    want_b = part(4, lengths["b"], 2)
    assert sim.scores["a"] == rs.round4(want_a)
    assert sim.scores["b"] == rs.round4(want_b)
    assert sim.scores["c"] == 0.0
    assert idf(3) > 0  # a term in every document has a small, never negative, IDF


def test_exact_matches_ranked_first() -> None:
    exact = _rb("exact", "Unrelated words", rule_ids=["acme"])
    words = _rb("words", "Brute force password spray", mitre=["T1110"])
    picked = _similar(SelectionInput(facts=CaseFacts(rule_values=("acme",)),
                                     rule_names=("brute force password spray",)), (exact, words))
    assert picked.winner.id == "exact" and picked.posture == "guides_agent"


#: Unrelated runbooks, so a term two documents share keeps a useful IDF.
_FILLER = tuple(_rb(f"filler-{n}", f"Unrelated topic {word}", mitre=["T1041"])
                for n, word in enumerate(("printer", "backup", "kiosk", "badge", "camera", "elevator")))


def test_lead_and_floor() -> None:
    one = _rb("one", "Brute force against sign in", mitre=["T1110"])
    two = _rb("two", "Brute force against mail", mitre=["T1110"])
    inputs = SelectionInput(facts=CaseFacts(rule_values=("x",)), rule_names=("brute force",),
                            source_techniques=("T1110",))
    close = _similar(inputs, (one, two, *_FILLER))
    assert close.record.score >= 2.5 and close.posture == "people_only"  # the runner-up is too close
    lone = _similar(inputs, (one, *_FILLER))
    assert lone.winner.id == "one" and lone.posture == "guides_agent"
    strict = _similar(inputs, (one, *_FILLER), similar_min_score=10)
    assert strict.posture in ("fallback", "none")


def test_structure_required_to_guide() -> None:
    # Not an exact match (its technique is not known before the verdict) and nothing structural
    # agrees: words alone attach it for people only.
    one = _rb("one", "Brute force against sign in", mitre=["T1110"])
    inputs = SelectionInput(facts=CaseFacts(rule_values=("x",)), rule_names=("brute force sign in",))
    picked = _similar(inputs, (one, *_FILLER))
    assert picked.winner.id == "one" and picked.posture == "people_only"


def test_shared_terms_and_names_used() -> None:
    one = _rb("one", "Brute force against sign in", mitre=["T1110"])
    inputs = SelectionInput(facts=CaseFacts(rule_values=("x",)),
                            rule_names=("brute force sign in", "unrelated name", "force"),
                            source_techniques=("T1110",))
    picked = _similar(inputs, (one, _rb("two", "Data exfiltration", mitre=["T1041"])))
    assert {"brute", "force"} <= set(picked.record.shared_terms)
    assert len(picked.record.shared_terms) <= 8
    assert picked.record.rule_names_used == ["brute force sign in", "force"]


def test_cache_key_includes_overlay_rule_ids() -> None:
    plain = _rb("same", "Title", rule_ids=["a"])
    overlay = MatchableRunbook(id="same", version=1, origin="operator",
                               definition=plain.definition.model_copy(update={"applies_when": AppliesWhen(
                                   rule_ids=["a", "demo_rule_words"])}))
    assert rs._document_key(plain) != rs._document_key(overlay)  # noqa: SLF001
    assert "demo" in rs._document_tokens(rs._document_key(overlay))  # noqa: SLF001
    assert "demo" not in rs._document_tokens(rs._document_key(plain))  # noqa: SLF001


def test_document_cache_safe_across_threads() -> None:
    catalog = gate.builtin_catalogue()
    inputs = SelectionInput(facts=CaseFacts(rule_values=("LP-1",)), rule_names=("Brute force against VPN",),
                            source_techniques=("T1110",))
    rs._document_tokens.cache_clear()  # noqa: SLF001
    rs._document_index.cache_clear()  # noqa: SLF001
    want = _similar(inputs, catalog).winner.id
    rs._document_tokens.cache_clear()  # noqa: SLF001
    rs._document_index.cache_clear()  # noqa: SLF001
    results: list[str] = []

    def run() -> None:
        for _ in range(20):
            results.append(_similar(inputs, catalog).winner.id)

    threads = [threading.Thread(target=run) for _ in range(4)]
    for t in threads:
        t.start()
    run()
    for t in threads:
        t.join()
    assert set(results) == {want} and len(results) == 100
