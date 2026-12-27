"""Ruling I80: the manifest rule the Console's Make primary reads.

``upsert_source`` keeps ``is_primary`` only for a save whose ingest mode is pull and whose
connector is not a receiver, and answers 200 either way. The Console's ``canBePrimary``
(``webui/src/soc/pages/sources-primary.ts``) offers Make primary only for a source stored with
ingest mode pull and, when the connector's manifest lists ingest modes, only when they include
pull. That is the server's rule only if every registered connector's manifest lists pull exactly
when it is not a receiver, which these tests hold for every connector the default registry holds:
on the registry itself, and through the route, by saving one source of each type with ingest
mode pull and asking for it to be primary.

NP-SRC-P9-V1-1: a manifest may list no ingest modes, and ``canBePrimary`` then lets the row's
own mode decide, so a plugin receiver whose manifest lists none and that is stored with ingest
mode pull is still offered Make primary. ``docs/USAGE.md`` and ``docs/sources/index.md`` say so:
a clause of theirs that says a receiver stored with ingest mode pull is never or not offered
Make primary says it of a built-in receiver, and the paragraph names the manifest that lists no
ingest modes.
"""

from __future__ import annotations

import re
from pathlib import Path

from app.connectors.base import ConnectorManifest
from app.connectors.registry import get_registry
from app.constants import IngestMode, SourceType

ROOT = Path(__file__).resolve().parents[2]
PAGES = (ROOT / "docs" / "USAGE.md", ROOT / "docs" / "sources" / "index.md")


def _registered() -> list[tuple[str, list[str], bool]]:
    reg = get_registry()
    rows = []
    for source_type in reg.source_types():
        manifest = reg.manifest(source_type)
        assert manifest is not None, source_type
        modes = [IngestMode(m).value for m in manifest.ingest_modes]
        rows.append((source_type.value, modes, reg.is_receiver(source_type)))
    return rows


def test_every_registered_manifest_lists_pull_exactly_when_it_is_not_a_receiver() -> None:
    rows = _registered()
    # The registry holds both kinds, so the rule is read on each.
    assert any(receiver for _, _, receiver in rows)
    assert any(not receiver for _, _, receiver in rows)
    wrong = [(st, modes, receiver) for st, modes, receiver in rows if ("pull" in modes) == receiver]
    assert wrong == [], wrong
    # Every manifest lists its ingest modes, so the Console never falls back to the row alone
    # for a registered connector.
    assert all(modes for _, modes, _ in rows)


def test_the_route_keeps_primary_exactly_when_the_manifest_lists_pull(client) -> None:
    rows = _registered()
    for source_type, modes, _receiver in rows:
        body = {
            "id": f"i80-{source_type}",
            "source_type": source_type,
            "display_name": f"I80 {source_type}",
            "enabled": False,
            "is_primary": True,
            # What a client outside the Console can store for any connector.
            "ingest_mode": "pull",
            "config": {},
        }
        response = client.post("/api/sources", json=body)
        assert response.status_code == 200, (source_type, response.text)
        saved = next(s for s in response.json()["sources"] if s["id"] == body["id"])
        assert saved["ingest_mode"] == "pull", source_type
        assert saved["is_primary"] is ("pull" in modes), (source_type, modes)


def _paragraphs(page: Path) -> list[str]:
    return [" ".join(p.split()) for p in page.read_text(encoding="utf-8").split("\n\n")]


def test_the_pages_name_the_manifest_that_lists_no_ingest_modes() -> None:
    # A connector may declare no ingest modes (a plugin manifest that leaves the list unset).
    assert ConnectorManifest(source_type=SourceType.WEBHOOK, display_name="Plugin").ingest_modes == []
    for page in PAGES:
        held = [p for p in _paragraphs(page) if "Make primary" in p and "ingest mode pull" in p]
        assert held, page
        for paragraph in held:
            assert "lists no ingest modes" in paragraph, (page.name, paragraph)
            # Each clause that says a receiver stored as pull is never or not offered it names
            # the receiver built-in in that clause.
            for clause in re.split(r"[.;,]\s+", paragraph):
                if "stored with ingest mode pull" not in clause:
                    continue
                if re.search(r"\bnever\b|\bnot offered\b", clause):
                    assert "built-in receiver" in clause, (page.name, clause)
