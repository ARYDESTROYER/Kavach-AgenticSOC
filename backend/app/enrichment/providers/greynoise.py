"""GreyNoise Community enrichment provider (Round 3 Wave 2).

The GreyNoise *Community* API answers "is this IP internet-background-noise / known-
benign / a known scanner?" for free with a key. We map its ``classification`` to a
0..100 score: ``malicious`` → 80, ``unknown`` → 40, ``benign`` → 0. ``riot``/``noise``
flags + the ``name`` become UNTRUSTED tags. Key-gated (``Secrets.greynoise_api_key``);
handles :class:`IndicatorKind.IP` only. ~50 lookups/week on the free Community tier —
honoured by the per-provider rate guard.
"""

from __future__ import annotations

from ...constants import IndicatorKind
from ...models import ProviderResult
from ...utils import now_utc
from ..base import EnrichmentProvider, ProviderManifest, ProviderSecretField
from ._common import http_json, rate_guard

_URL = "https://api.greynoise.io/v3/community/{ip}"
_SCORE = {"malicious": 80, "unknown": 40, "benign": 0}


class GreyNoiseProvider(EnrichmentProvider):
    name = "greynoise"

    @classmethod
    def manifest(cls) -> ProviderManifest:
        return ProviderManifest(
            name=cls.name,
            display_name="GreyNoise Community",
            description=(
                "Internet-background-noise / scanner classification. Tells you whether "
                "an IP is a known benign scanner, malicious, or unseen."
            ),
            indicator_kinds=[IndicatorKind.IP],
            config_key="use_greynoise",
            secret_fields=[
                ProviderSecretField(
                    key="greynoise_api_key",
                    label="GreyNoise API key",
                    required=True,
                    help="Free Community API key from your GreyNoise account.",
                    help_link="https://viz.greynoise.io/account/api-key",
                ),
            ],
            keyless=False,
            free_tier=("A small weekly allowance with a free Community key; the GreyNoise "
                       "page shows the current figure"),
            docs_url="https://docs.greynoise.io/docs/using-the-greynoise-community-api",
            default_enabled=False,
            setup_steps=[
                "Create a free GreyNoise account and open "
                "viz.greynoise.io/account/api-key, then select View API Key.",
                "Copy the key and paste it into the key field below.",
                "GreyNoise is off by default. Turn it on after you save the key.",
                "A key saved here lasts until the backend restarts. To keep it, set "
                "TLSOC_GREYNOISE_API_KEY in the deployment's .env file; until then, the "
                "Console installs no update.",
            ],
            example=(
                "GreyNoise tells you an IP hammering your firewall is a known "
                "internet-wide scanner (benign background noise) rather than a "
                "targeted attacker: the single fastest way to close mass-scan "
                "false positives."
            ),
        )

    async def _lookup(self, value: str, kind: IndicatorKind) -> ProviderResult:
        key = self._secret("greynoise_api_key")
        if not key:
            return ProviderResult(
                provider=self.name, indicator=value, indicator_kind=kind.value,
                ok=False, error="greynoise: no api key",
            )
        await rate_guard(self.name)
        data = await http_json(
            _URL.format(ip=value),
            headers={"key": key, "Accept": "application/json"},
        )
        data = data if isinstance(data, dict) else {}
        classification = str(data.get("classification") or "unknown").lower()
        score = _SCORE.get(classification, 40)
        tags: list[str] = [f"classification:{classification}"]
        if data.get("noise"):
            tags.append("noise")
        if data.get("riot"):
            tags.append("riot")
        name = data.get("name")
        if name:
            tags.append(str(name))
        return ProviderResult(
            provider=self.name, indicator=value, indicator_kind=kind.value,
            score=score, malicious=score >= 50,
            confidence=0.7 if classification != "unknown" else 0.3,
            tags=tags,
            raw={
                "classification": classification,
                "noise": data.get("noise"),
                "riot": data.get("riot"),
                "name": name,
                "last_seen": data.get("last_seen"),
                "link": data.get("link"),
            },
            ok=True, ts=now_utc(),
        )
