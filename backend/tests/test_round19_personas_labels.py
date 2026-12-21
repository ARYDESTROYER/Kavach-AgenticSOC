"""Round 19 UIX SPEC 4.3: persona labels in sentence case, ids unchanged.

Labels are display text only (they reach no prompt; the pipeline logs ``persona.id``),
so the change is wording: the first character upper case, no other word capitalised
except the acronym ``EDR``."""

from __future__ import annotations

from fastapi.testclient import TestClient

from app.agents.personas import GENERALIST_ID, all_personas

EXPECTED = {
    GENERALIST_ID: "Generalist analyst",
    "cloud_identity": "Cloud identity analyst",
    "identity_access": "Identity and access analyst",
    "web_application": "Web application analyst",
    "network_recon": "Network and reconnaissance analyst",
}
ALL_LABELS = {
    "Generalist analyst",
    "Cloud identity analyst",
    "Identity and access analyst",
    "Web application analyst",
    "Network and reconnaissance analyst",
    "Data protection analyst",
    "Malware and EDR analyst",
    "Threat intelligence analyst",
}
ACRONYMS = {"EDR"}


def test_every_label_is_sentence_case() -> None:
    for persona in all_personas():
        words = persona.label.split()
        assert words and words[0][0].isupper(), persona.label
        for word in words[1:]:
            if word in ACRONYMS:
                continue
            assert word == word.lower(), f"{persona.id}: {persona.label!r}"
        assert "&" not in persona.label and "/" not in persona.label and "-" not in persona.label


def test_the_labels_are_the_spec_wording() -> None:
    labels = {p.label for p in all_personas()}
    assert labels == ALL_LABELS
    by_id = {p.id: p.label for p in all_personas()}
    for pid, label in EXPECTED.items():
        assert by_id[pid] == label


def test_ids_are_unchanged() -> None:
    ids = {p.id for p in all_personas()}
    assert {GENERALIST_ID, "cloud_identity", "identity_access", "web_application",
            "network_recon"} <= ids
    assert len(ids) == 8


def test_the_catalog_route_serves_the_labels() -> None:
    from app.main import app

    with TestClient(app) as client:
        body = client.get("/api/personas").json()
    items = body.get("personas", body) if isinstance(body, dict) else body
    labels = {p["label"] for p in items}
    assert labels == ALL_LABELS
