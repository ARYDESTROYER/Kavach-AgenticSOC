"""Round 21 KGD part 1: enrichment provider keys and their copy.

Offline. The abuse.ch trio needs its free Auth-Key (KGD-D8, abuse.ch made it mandatory on
30 June 2025): key-gated, still default on, one shared secret field, an unanswered lookup
marked ``no_answer`` and otherwise neutral (#3). VirusTotal quotes its licence, AbuseIPDB
links its keys page, GreyNoise states its own default, and every changed provider's last
setup step names its environment variable and says the Console installs no update until it
is there (KGD-D18).
"""

from __future__ import annotations

from typing import Any

import pytest

from app.api import routes_enrichment
from app.config import EnrichmentConfig, Secrets
from app.constants import IndicatorKind
from app.engine.update_service import _RUNTIME_SECRET_FIELDS
from app.enrichment.providers import abusech
from app.enrichment.registry import get_provider_registry

TRIO = ("urlhaus", "threatfox", "malwarebazaar")
CHANGED = ("urlhaus", "threatfox", "malwarebazaar", "virustotal", "abuseipdb", "greynoise")
UPDATE_SENTENCE = "until then, the Console installs no update."


def _secrets(**overrides: Any) -> Secrets:
    return Secrets(_env_file=None, **overrides)  # type: ignore[call-arg]


def _manifests() -> dict:
    return {m.name: m for m in get_provider_registry().manifests()}


def test_trio_key_gated_default_on():
    manifests = _manifests()
    config = EnrichmentConfig()
    for name in TRIO:
        manifest = manifests[name]
        assert manifest.keyless is False, name
        assert [f.key for f in manifest.secret_fields] == ["abusech_auth_key"], name
        field = manifest.secret_fields[0]
        assert field.required is True and field.label == "abuse.ch Auth-Key"
        assert field.help_link == "https://auth.abuse.ch/"
        assert "Saving it here sets it for all three." in field.help
        assert manifest.default_enabled is True, name
        # The manifest mirrors the shipped toggle, which stays on (no config migration).
        assert getattr(config, manifest.config_key) is True, name
        assert "Needs a free abuse.ch Auth-Key." in manifest.description
        assert "Keyless" not in manifest.description and "keyless" not in manifest.free_tier.lower()
    assert manifests["urlhaus"].docs_url == "https://urlhaus.abuse.ch/api/"
    assert manifests["threatfox"].docs_url == "https://threatfox.abuse.ch/api/"
    assert manifests["malwarebazaar"].docs_url == "https://bazaar.abuse.ch/api/"


@pytest.mark.parametrize("kind", [IndicatorKind.DOMAIN, IndicatorKind.URL, IndicatorKind.FILE_HASH])
def test_trio_not_dispatched_without_key(kind):
    names = {c.name for c in get_provider_registry().for_indicator(kind, EnrichmentConfig(), _secrets())}
    assert not names & set(TRIO), (kind, names)


@pytest.mark.parametrize("kind, expected", [
    (IndicatorKind.DOMAIN, {"urlhaus", "threatfox"}),
    (IndicatorKind.URL, {"urlhaus", "threatfox"}),
    (IndicatorKind.FILE_HASH, {"threatfox", "malwarebazaar"}),
])
def test_trio_dispatched_with_key(kind, expected):
    names = {c.name for c in get_provider_registry().for_indicator(
        kind, EnrichmentConfig(), _secrets(abusech_auth_key="k"))}
    assert expected <= names, (kind, names)


def test_one_key_marks_all_three_present(client):
    client.app.include_router(routes_enrichment.router)
    before = {p["name"]: p for p in client.get("/api/enrichment/providers").json()["providers"]}
    assert all(before[name]["key_present"] is False for name in TRIO)
    response = client.post("/api/enrichment/providers/urlhaus/secrets",
                           json={"secrets": {"abusech_auth_key": "k-value-1"}})
    assert response.status_code == 200, response.text
    assert response.json()["key_present"] is True
    after = {p["name"]: p for p in client.get("/api/enrichment/providers").json()["providers"]}
    for name in TRIO:
        assert after[name]["key_present"] is True, name
        field = next(f for f in after[name]["secret_fields"] if f["key"] == "abusech_auth_key")
        assert field["configured"] is True
    state = client.app.state.tlsoc

    async def _rows():
        return await state.control_audit.records(limit=50)

    rows = [r for r in client.portal.call(_rows) if r.get("action") == "enrichment.secrets_updated"]
    assert rows, "the key change is audited"
    assert "abusech_auth_key" in str(rows[-1])
    assert "k-value-1" not in str(rows)


def test_virustotal_states_the_licence():
    manifest = _manifests()["virustotal"]
    term = "must not be used in commercial products or services"
    assert term in manifest.free_tier
    assert term in manifest.secret_fields[0].help
    assert any(term in step for step in manifest.setup_steps)
    assert any("Check VirusTotal's terms" in step for step in manifest.setup_steps)
    copy = " ".join([manifest.description, manifest.free_tier, manifest.secret_fields[0].help,
                     *manifest.setup_steps])
    assert "Premium key" not in copy and "needs a Premium" not in copy


def test_abuseipdb_links_the_keys_page():
    manifest = _manifests()["abuseipdb"]
    assert manifest.secret_fields[0].help_link == "https://www.abuseipdb.com/account/api/keys"
    assert manifest.secret_fields[0].help == "Your AbuseIPDB API key, sent as the Key header."
    assert manifest.free_tier == "1,000 checks a day with a free key, reset at midnight UTC"


def test_greynoise_setup_states_its_own_default():
    manifest = _manifests()["greynoise"]
    assert manifest.default_enabled is False
    steps = " ".join(manifest.setup_steps)
    assert "GreyNoise is off by default. Turn it on after you save the key." in steps
    # No sentence claims every keyed provider is off (AbuseIPDB, VirusTotal and the
    # abuse.ch trio need a key and are on).
    assert "Key-gated providers stay off" not in steps
    assert "stay off until you" not in steps


@pytest.mark.parametrize("name", CHANGED)
def test_guides_say_updates_wait_for_env(name):
    """Every changed provider's last setup step names its ``TLSOC_`` variable and says the
    Console installs no update until the key is there (KGD-D18). The claim holds because the
    supervised update refuses while an in-memory key differs from ``.env``."""
    manifest = _manifests()[name]
    last = manifest.setup_steps[-1]
    key = manifest.secret_fields[0].key
    assert f"TLSOC_{key.upper()}" in last, (name, last)
    assert last.endswith(UPDATE_SENTENCE), (name, last)
    assert key in _RUNTIME_SECRET_FIELDS


# --------------------------------------------------------------------------- #
# The no_answer mark (KGD-D8): neutral, as today, but visible.
# --------------------------------------------------------------------------- #
def _soft(monkeypatch, payload: Any) -> None:
    async def fake(url, **kwargs):  # noqa: ANN001
        return payload

    monkeypatch.setattr(abusech, "http_json", fake)


@pytest.mark.parametrize("cls, value, kind", [
    (abusech.URLhausProvider, "bad.example", IndicatorKind.DOMAIN),
    (abusech.URLhausProvider, "https://bad.example/x", IndicatorKind.URL),
    (abusech.ThreatFoxProvider, "198.51.100.7", IndicatorKind.IP),
    (abusech.MalwareBazaarProvider, "a" * 64, IndicatorKind.FILE_HASH),
])
async def test_unanswered_lookup_is_marked_and_neutral(monkeypatch, cls, value, kind):
    # http_json_soft returns None for any transport or HTTP error, a 401 for a wrong key
    # among them.
    _soft(monkeypatch, None)
    result = await cls(EnrichmentConfig(), _secrets(abusech_auth_key="wrong")).lookup(value, kind)
    assert result.ok is True and result.score == 0 and result.malicious is False
    assert result.error is None
    assert result.raw == {"query_status": "no_answer"}


@pytest.mark.parametrize("cls, value, kind", [
    (abusech.URLhausProvider, "bad.example", IndicatorKind.DOMAIN),
    (abusech.ThreatFoxProvider, "198.51.100.7", IndicatorKind.IP),
    (abusech.MalwareBazaarProvider, "a" * 64, IndicatorKind.FILE_HASH),
])
async def test_answered_lookup_keeps_its_own_status(monkeypatch, cls, value, kind):
    _soft(monkeypatch, {"query_status": "no_results"})
    result = await cls(EnrichmentConfig(), _secrets(abusech_auth_key="k")).lookup(value, kind)
    assert result.ok is True and result.score == 0 and result.malicious is False
    assert result.raw == {"query_status": "no_results"}


async def test_lookup_sends_the_auth_key_header(monkeypatch):
    calls: list[dict] = []

    async def fake(url, **kwargs):  # noqa: ANN001
        calls.append(kwargs)
        return {"query_status": "no_results"}

    monkeypatch.setattr(abusech, "http_json", fake)
    provider = abusech.ThreatFoxProvider(EnrichmentConfig(), _secrets(abusech_auth_key="k-1"))
    await provider.lookup("198.51.100.7", IndicatorKind.IP)
    assert calls and calls[0]["headers"] == {"Auth-Key": "k-1"}
