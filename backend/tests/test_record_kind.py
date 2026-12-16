"""Round 20 (LOGS SPEC 4.3, A1, A2, A9, A10): one rule for alerts, event logs and records whose
feed declares no role.

* ``record_kind_of`` over the matrix: alerts feed, declared events feed, a feed without an
  explicit role, no feed, push declared alerts and events, push undeclared, a Demo simulator;
* rows (``log_row``, the explorer row, chat rows) carry it, and an undeclared record never
  reads ``alert`` or ``event``;
* a data stream's backing index is filed by its stream's feed on read paths only (the poll
  path keeps ``_feed_for_index``);
* a kind filter re-reads the index list when it may miss the window's newest index.
"""

from __future__ import annotations

import time

import pytest

from app.agents.chat_tools.logs import browse_row, event_row
from app.config import IndexPattern, Preferences, SourceInstance
from app.connectors.elastic import ElasticConnector, LogFilterQuery
from app.constants import IngestMode, SourceType
from app.engine import log_explore
from app.engine.log_rows import LogFilter, log_row
from app.engine.record_kind import (
    KindIndices,
    feed_record_kind,
    kind_label,
    kinds_sentence,
    normalise_kind_filter,
    push_source_kind,
    record_kind_of,
    source_kind_indices,
)
from app.es.fake import InMemoryESClient
from app.models import RawEvent


def _feed(**raw) -> IndexPattern:
    return IndexPattern.model_validate(raw)


# --------------------------------------------------------------------------- #
# A1: the matrix
# --------------------------------------------------------------------------- #
def test_record_kind_of_reads_the_declared_role_only() -> None:
    assert record_kind_of(RawEvent(id="a", index_role="alerts")) == "alert"
    assert record_kind_of(RawEvent(id="e", index_role="events", role_declared=True)) == "event"
    # A feed without an explicit role (role defaults to events) and no feed at all.
    assert record_kind_of(RawEvent(id="u", index_role="events", role_declared=False)) == "undeclared"
    assert record_kind_of(RawEvent(id="n")) == "undeclared"
    # A Demo simulator: declared by construction (telemetry is an event, a native alert an alert).
    assert record_kind_of(RawEvent(id="s"), simulated=True) == "event"
    assert record_kind_of(RawEvent(id="sa", index_role="alerts"), simulated=True) == "alert"


def test_feed_record_kind() -> None:
    assert feed_record_kind(_feed(pattern="a-*", role="alerts")) == "alert"
    assert feed_record_kind(_feed(pattern="e-*", role="events")) == "event"
    assert feed_record_kind(_feed(pattern="x-*")) == "undeclared"
    assert feed_record_kind(IndexPattern.model_validate("plain-*")) == "undeclared"
    with pytest.raises(ValueError):
        feed_record_kind(_feed(pattern="i-*", role="ignore"))


def _push(config: dict) -> SourceInstance:
    return SourceInstance(id="p", source_type=SourceType.WEBHOOK, ingest_mode=IngestMode.PUSH_HTTP, config=config)


def test_push_source_kind() -> None:
    assert push_source_kind(_push({"role": "alerts"})) == "alert"
    assert push_source_kind(_push({"role": "events"})) == "event"
    assert push_source_kind(_push({})) == "undeclared"
    assert push_source_kind(None) == "undeclared"


def test_the_rule_sheet_role_wraps_the_one_rule() -> None:
    from app.api.routes_rule_summary import _event_role

    assert _event_role(RawEvent(id="a", index_role="alerts")) == "alerts"
    assert _event_role(RawEvent(id="e", role_declared=True)) == "events"
    assert _event_role(RawEvent(id="u")) is None
    assert _event_role(RawEvent(id="s"), simulated=True) == "events"


def test_words_sentences_and_filter_aliases() -> None:
    assert kinds_sentence({"alert": 3, "event": 41}) == "3 alerts and 41 events"
    assert kinds_sentence({"undeclared": 12}) == "12 records whose feed declares no role"
    assert kinds_sentence({}) == "no records"
    assert kinds_sentence({"alert": 1}) == "1 alert"
    assert [kind_label(k) for k in ("alert", "event", "undeclared")] == ["Alert", "Event", "Undeclared"]
    assert normalise_kind_filter("any") is None
    assert normalise_kind_filter("Event logs") == "event"
    assert normalise_kind_filter("telemetry") == "event"
    assert normalise_kind_filter("alerts") == "alert"
    assert normalise_kind_filter("nonsense") == "nonsense"  # left for validation to refuse


# --------------------------------------------------------------------------- #
# A2: rows carry the kind; undeclared never reads alert or event
# --------------------------------------------------------------------------- #
@pytest.mark.parametrize("role,declared,simulated,expected", [
    ("alerts", True, False, "alert"), ("events", True, False, "event"), ("events", False, False, "undeclared"),
    ("events", False, True, "event"), ("alerts", False, True, "alert"),
])
def test_rows_carry_the_kind(role: str, declared: bool, simulated: bool, expected: str) -> None:
    ev = RawEvent(id="x", index="i", source={"message": "m"}, index_role=role, role_declared=declared,
                  source_id="s")
    assert log_row(ev, simulated=simulated)["record_kind"] == expected
    assert event_row(ev, "S", simulated=simulated)["record_kind"] == expected
    row = {**log_row(ev, simulated=simulated), "source_id": "s", "source_name": "S"}
    assert browse_row(row)["record_kind"] == expected


def test_an_undeclared_record_is_never_called_alert_or_event() -> None:
    for role in ("events", None, ""):
        for index in ("x", "", "logs-1"):
            ev = RawEvent(id="u", index=index, index_role=role or "events", role_declared=False)
            assert record_kind_of(ev) == "undeclared"
            assert log_row(ev)["record_kind"] == "undeclared"
            assert log_row(ev)["role"] == "events"  # the compatibility field keeps its meaning


def test_log_filter_matches_the_kind_in_python() -> None:
    flt = LogFilter.parse(record_kind="alerts")
    assert flt.record_kind == "alert" and flt.active and flt.echo()["record_kind"] == "alert"
    assert flt.matches_event(RawEvent(id="a", index_role="alerts"), scale_max=100)
    assert not flt.matches_event(RawEvent(id="e", role_declared=True), scale_max=100)
    sim = LogFilter.parse(record_kind="event")
    assert sim.matches_event(RawEvent(id="s"), scale_max=100, simulated=True)
    assert not sim.matches_event(RawEvent(id="s"), scale_max=100)
    with pytest.raises(ValueError):
        LogFilter.parse(record_kind="bogus")
    assert "record_kind" not in LogFilter.parse().echo()


# --------------------------------------------------------------------------- #
# A9: data streams
# --------------------------------------------------------------------------- #
ALERT_DS = ".ds-logs-alerts-default-2026.12.16-000001"
EVENT_DS = ".ds-logs-events-default-2026.12.16-000001"


def _stream_connector(client: InMemoryESClient) -> ElasticConnector:
    return ElasticConnector(client, config={
        "data_view_pattern": "logs-*", "time_field": "@timestamp",
        "index_patterns": [{"pattern": "logs-alerts-*", "role": "alerts", "id": "al"},
                           {"pattern": "logs-events-*", "role": "events", "id": "ev"}],
    }, connector_id="ds")


class _StreamClient(InMemoryESClient):
    """The fake with Elasticsearch's data stream resolution (a pattern such as ``logs-alerts-*``
    matches the stream ``logs-alerts-default`` and so its backing indices), for this test only:
    ``es/fake.py`` belongs to HUNT this round."""

    def _matching_indices(self, pattern: str) -> list[str]:
        import fnmatch
        import re

        names = super()._matching_indices(pattern)
        for name in self.docs:
            m = re.match(r"^\.ds-(?P<stream>.+)-\d{4}\.\d{2}\.\d{2}-\d{6}$", name)
            if m and name not in names and any(fnmatch.fnmatch(m.group("stream"), part.strip())
                                               for part in pattern.split(",")):
                names.append(name)
        return names


def _stream_client() -> InMemoryESClient:
    client = _StreamClient()
    now = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    client.add_log(ALERT_DS, {"@timestamp": now, "message": "alert", "source": {"ip": "10.0.0.1"}}, doc_id="a1")
    client.add_log(EVENT_DS, {"@timestamp": now, "message": "event", "source": {"ip": "10.0.0.1"}}, doc_id="e1")
    return client


def test_a_backing_index_is_filed_by_its_streams_feed_on_read_paths_only() -> None:
    conn = _stream_connector(_stream_client())
    assert conn._feed_for_index(ALERT_DS) is None  # the poll path is unchanged (#4)
    assert conn._feed_for_read_index(ALERT_DS).id == "al"
    assert conn._feed_for_read_index(EVENT_DS).id == "ev"
    assert conn._feed_for_read_index("logs-alerts-x").id == "al"
    assert conn._feed_for_read_index(".ds-other-2026.12.16-000001") is None


async def test_data_stream_rows_read_alert_and_event_and_kind_filters_compile_to_backing_indices() -> None:
    log_explore.clear_index_lists()
    client = _stream_client()
    conn = _stream_connector(client)
    prefs = Preferences()
    result = await conn.search(prefs, LogFilterQuery(time_from="now-1h", time_to="now", size=10))
    kinds = {ev.id: record_kind_of(ev) for ev in result.events}
    assert kinds == {"a1": "alert", "e1": "event"}
    held = await source_kind_indices(conn, prefs, "ds")
    assert held is not None and held.alert == (ALERT_DS,) and held.event == (EVENT_DS,)
    only_alerts = await conn.search(prefs, LogFilterQuery(time_from="now-1h", time_to="now", size=10,
                                                          index_any=list(held.indices("alert"))))
    assert [ev.id for ev in only_alerts.events] == ["a1"]
    assert '_index : (".ds-logs-alerts-default-2026.12.16-000001")' in only_alerts.rendering.query
    nothing = await conn.search(prefs, LogFilterQuery(time_from="now-1h", time_to="now", size=10, index_any=[]))
    assert nothing.events == [] and "not _index : *" in nothing.rendering.query


async def test_the_explorer_role_files_backing_indices_by_their_stream() -> None:
    log_explore.clear_index_lists()
    conn = _stream_connector(_stream_client())
    roles, feeds = await log_explore._role_feed_indices(conn, conn._effective_prefs(Preferences()), "ds")
    assert roles["alerts"] == [ALERT_DS] and roles["events"] == [EVENT_DS]
    assert feeds == {"al": [ALERT_DS], "ev": [EVENT_DS]}


# --------------------------------------------------------------------------- #
# A10: freshness
# --------------------------------------------------------------------------- #
async def test_a_kind_list_fetched_before_the_window_end_is_read_again() -> None:
    log_explore.clear_index_lists()
    client = _stream_client()
    conn = _stream_connector(client)
    prefs = Preferences()
    first = await source_kind_indices(conn, prefs, "ds")
    assert first is not None and first.event == (EVENT_DS,)
    # A rollover after the cache was filled: a new backing index.
    rolled = ".ds-logs-events-default-2026.12.16-000002"
    client.add_log(rolled, {"@timestamp": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "message": "new"},
                   doc_id="e2")
    cached = await source_kind_indices(conn, prefs, "ds")
    assert rolled not in cached.event  # within the 60 s cache, no freshness bound
    fresh = await source_kind_indices(conn, prefs, "ds", fresh_after_ms=int(time.time() * 1000) + 1)
    assert rolled in fresh.event and fresh.fetched_at_ms >= first.fetched_at_ms


async def test_unlistable_and_non_native_sources_read_none() -> None:
    class _Ring:
        connector_id = "ring"

    assert await source_kind_indices(_Ring(), Preferences(), "ring") is None
    client = _stream_client()
    client.field_caps_error = RuntimeError("no")
    log_explore.clear_index_lists()
    assert await source_kind_indices(_stream_connector(client), Preferences(), "ds") is None


def test_kind_indices_helpers() -> None:
    held = KindIndices(alert=("a",), event=(), undeclared=("u",), fetched_at_ms=1)
    assert held.kinds() == ("alert", "undeclared") and held.single_kind() is None
    assert KindIndices(event=("e",)).single_kind() == "event"
    assert held.kind_of_index("u") == "undeclared" and held.all_indices() == ("a", "u")
