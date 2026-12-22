"""Round 21 KGD part 1: the key guide data against the live registries.

Offline. The stdlib generator (``scripts/build_key_guides.py``, loaded here by path)
validates the guide data's shape; these tests check what only the backend knows: every
target names a real connector field, provider, secret, notification channel or single
sign-on preset; held guides wait for connectors that cannot be read yet; the Elasticsearch
guide's code is the manifest's one read-only request and grants reading only (#1); every
enrichment and AI guide says that a key saved in the Console lasts until a restart and that
the Console installs no update until the key is in ``.env`` (KGD-D18); the guide data is
portable (FIX's B8 guard); the generated pages reach the chat knowledge corpus (#5); and the
generator needs nothing beyond the standard library and makes no model call (#6).
"""

from __future__ import annotations

import ast
import importlib.util
import ipaddress
import json
import re
import sys
from pathlib import Path
from urllib.parse import urlparse

import pytest

from app.config import NotificationChannelConfig, Secrets
from app.connectors.elastic import READ_ONLY_KEY_REQUEST, ElasticConnector
from app.connectors.registry import get_registry
from app.constants import SourceType
from app.engine.update_service import _RUNTIME_SECRET_FIELDS
from app.enrichment.registry import get_provider_registry

ROOT = Path(__file__).resolve().parents[2]
GENERATOR_PATH = ROOT / "scripts" / "build_key_guides.py"
UPDATE_SENTENCE = "until then, the Console installs no update."


def _generator():
    name = "_kgd_build_key_guides_under_test"
    if name in sys.modules:
        return sys.modules[name]
    spec = importlib.util.spec_from_file_location(name, GENERATOR_PATH)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


@pytest.fixture(scope="module")
def gen():
    return _generator()


@pytest.fixture(scope="module")
def guides(gen):
    return gen.load_guides(ROOT)


def _ready(guides):
    return [g for g in guides if g["status"] == "ready"]


def _by_id(guides, guide_id):
    return next(g for g in guides if g["id"] == guide_id)


# --------------------------------------------------------------------------- #
# Targets (KGD SPEC 5.1).
# --------------------------------------------------------------------------- #
def _check_target(target: dict) -> str | None:
    """Why a target names nothing real, or ``None``."""
    surface, ident, field = target["surface"], target["id"], target["field"]
    if surface == "source":
        try:
            source_type = SourceType(ident)
        except ValueError:
            return f"{ident} is not a SourceType"
        manifest = get_registry().manifest(source_type)
        if manifest is None:
            return f"{ident} is not a registered connector"
        keys = {f.key for f in manifest.auth_fields + manifest.config_fields}
        return None if field in keys else f"{ident} has no field {field}"
    if surface == "enrichment":
        provider = get_provider_registry().get(ident)
        if provider is None:
            return f"{ident} is not a registered provider"
        keys = {f.key for f in provider.manifest().secret_fields}
        if field is not None and field not in keys:
            return f"{ident} has no secret field {field}"
        return None if keys else f"{ident} has no key to find"
    if surface == "secret":
        return None if ident in Secrets.model_fields and field is None else f"{ident} is not a Secrets field"
    if surface == "notification":
        literal = NotificationChannelConfig.model_fields["type"].annotation
        return None if ident in getattr(literal, "__args__", ()) and field is None else f"{ident} is not a channel type"
    if surface == "sso":
        ok = ident in ("google", "microsoft") and field in ("client_id", "client_secret", "tenant")
        return None if ok else f"{ident}/{field} is not a single sign-on target"
    return f"unknown surface {surface}"


def test_every_ready_guide_targets_a_real_field(guides):
    problems = [
        f"{g['id']}: {problem}"
        for g in _ready(guides) for t in g["applies_to"] if (problem := _check_target(t))
    ]
    assert problems == []
    assert len(_ready(guides)) == 12


def test_no_target_has_two_ready_guides(guides):
    seen: dict[tuple, str] = {}
    for guide in _ready(guides):
        for t in guide["applies_to"]:
            key = (t["surface"], t["id"], t["field"])
            assert key not in seen, (key, seen.get(key), guide["id"])
            seen[key] = guide["id"]
    # The first source guides sit under the fields the Add a source flow shows.
    assert seen[("source", "elasticsearch", "es_api_key")] == "elasticsearch-read-key"
    assert seen[("source", "elasticsearch", "es_url")] == "elastic-cloud-endpoint"
    assert seen[("notification", "teams", None)] == "teams-workflow"


def test_held_guides_target_unreadable_connectors_only(guides):
    held = [g for g in guides if g["status"] == "held"]
    assert {g["id"] for g in held} == {"opensearch-read-user", "wazuh-read-user"}
    for guide in held:
        for t in guide["applies_to"]:
            assert t["surface"] == "source", guide["id"]
            assert _check_target(t) is None, guide["id"]
            assert get_registry().manifest(SourceType(t["id"])).read_support == "not_yet", guide["id"]


# --------------------------------------------------------------------------- #
# The one read-only key request (KGD-D5, #1).
# --------------------------------------------------------------------------- #
def _request_body() -> dict:
    head, _, body = READ_ONLY_KEY_REQUEST.partition("\n")
    assert head == "POST /_security/api_key"
    return json.loads(body)


def test_elastic_guide_code_equals_manifest_request(guides):
    guide = _by_id(guides, "elasticsearch-read-key")
    codes = [s["code"] for s in guide["steps"] if s["code"]]
    assert len(codes) == 2
    descriptors, request = codes
    assert request["body"] == READ_ONLY_KEY_REQUEST
    key = next(f for f in ElasticConnector.manifest().auth_fields if f.key == "es_api_key")
    assert key.help_code == READ_ONLY_KEY_REQUEST
    assert json.loads(descriptors["body"]) == _request_body()["role_descriptors"]
    assert descriptors["patterns"] == request["patterns"] == "all-logs-*"


def test_read_only_request_grants_read_only():
    body = _request_body()
    assert body["name"] == "agentic-soc-read"
    (role,) = body["role_descriptors"].values()
    assert role["cluster"] == []
    default = next(f for f in ElasticConnector.manifest().config_fields if f.key == "data_view_pattern").default
    for index in role["indices"]:
        assert set(index["privileges"]) <= {"read", "view_index_metadata"}
        # The shown request reads a default source.
        assert index["names"] == [default]
    assert "tlsoc" not in READ_ONLY_KEY_REQUEST.lower()


# --------------------------------------------------------------------------- #
# Links and the update sentence (KGD-D18, KGD-D19).
# --------------------------------------------------------------------------- #
def _registrable(host: str) -> str:
    return ".".join(host.split(".")[-2:])


def test_enrichment_guides_link_the_providers_vendor(gen, guides):
    registry = get_provider_registry()
    checked = 0
    for guide in _ready(guides):
        for t in guide["applies_to"]:
            if t["surface"] != "enrichment":
                continue
            manifest = registry.get(t["id"]).manifest()
            vendor_hosts = {urlparse(manifest.docs_url or "").hostname}
            vendor_hosts |= {urlparse(f.help_link).hostname for f in manifest.secret_fields if f.help_link}
            vendor_domains = {_registrable(h) for h in vendor_hosts if h}
            link_hosts = {urlparse(link["href"]).hostname for link in guide["links"]}
            assert link_hosts <= gen.LINK_HOSTS
            assert {_registrable(h) for h in link_hosts} & vendor_domains, (guide["id"], t["id"])
            checked += 1
    assert checked == 6  # VirusTotal, AbuseIPDB, the abuse.ch trio, GreyNoise


def _guide_keys(guide) -> list[str]:
    """The secret keys an enrichment or AI guide is about."""
    keys = []
    for t in guide["applies_to"]:
        if t["surface"] == "enrichment":
            keys += [f.key for f in get_provider_registry().get(t["id"]).manifest().secret_fields]
        elif t["surface"] == "secret" and t["id"] in ("openai_api_key", "anthropic_api_key"):
            keys.append(t["id"])
    return sorted(set(keys))


def test_guides_say_updates_wait_for_env(guides):
    """Every enrichment and AI guide's last step names its ``TLSOC_`` variable and says the
    Console installs no update until it is there; the supervised update does refuse while
    an in-memory key differs from ``.env``."""
    checked = 0
    for guide in _ready(guides):
        keys = _guide_keys(guide)
        if not keys:
            continue
        last = guide["steps"][-1]["text"]
        for key in keys:
            assert f"`TLSOC_{key.upper()}`" in last, (guide["id"], last)
            assert key in _RUNTIME_SECRET_FIELDS
        assert last.endswith(UPDATE_SENTENCE), (guide["id"], last)
        assert "lasts until the backend restarts" in last
        checked += 1
    assert checked == 6  # VirusTotal, AbuseIPDB, abuse.ch, GreyNoise, OpenAI, Anthropic


def test_guides_never_mint_compatibility_names(guides):
    def strings(value):
        if isinstance(value, str):
            yield value
        elif isinstance(value, dict):
            for item in value.values():
                yield from strings(item)
        elif isinstance(value, (list, tuple)):
            for item in value:
                yield from strings(item)

    for guide in guides:
        payload = {k: v for k, v in guide.items() if not k.startswith("_")}
        for text in strings(payload):
            assert not re.search(r"tlsoc", re.sub(r"TLSOC_[A-Z0-9_]+", "", text), re.I), (guide["id"], text)


# --------------------------------------------------------------------------- #
# Portability (FIX's B8 guard, contract C6).
# --------------------------------------------------------------------------- #
_IP_RE = re.compile(r"(?<![\w.])(?:\d{1,3}\.){3}\d{1,3}(?![\w.])")
_INTERNAL_HOST_RE = re.compile(r"\b[\w.-]+\.(?:local|lan|corp|internal|intranet|localdomain|home\.arpa)\b", re.I)
_EMAIL_RE = re.compile(r"[\w.+-]+@([\w-]+(?:\.[\w-]+)+)")
_DOC_NETS = [ipaddress.ip_network(n) for n in ("192.0.2.0/24", "198.51.100.0/24", "203.0.113.0/24",
                                                 "127.0.0.0/8", "0.0.0.0/32")]


def _local_strict_findings() -> list[str]:
    """The B8 rules for a ``strict`` set, applied to the raw guide files."""
    findings = []
    for path in sorted((ROOT / "docs" / "guides" / "keys").glob("*.toml")):
        text = path.read_text(encoding="utf-8")
        for token in _IP_RE.findall(text):
            try:
                ip = ipaddress.ip_address(token)
            except ValueError:
                continue
            if not any(ip in net for net in _DOC_NETS):
                findings.append(f"{path.name}: address {token}")
        findings += [f"{path.name}: host {m.group(0)}" for m in _INTERNAL_HOST_RE.finditer(text)
                     if m.group(0).lower() != "host.docker.internal"]
        if "lumenpay" in text.lower():
            findings.append(f"{path.name}: the Demo organisation's name")
        for match in _EMAIL_RE.finditer(text):
            domain = match.group(1).lower()
            if domain not in ("example.com", "example.org", "example.net") and not domain.endswith(
                    (".example", ".test", ".invalid")):
                findings.append(f"{path.name}: e-mail address {match.group(0)}")
    return findings


def test_guide_data_passes_the_portability_guard():
    assert _local_strict_findings() == []
    try:
        from tests import test_shipped_content_portable as guard
    except ImportError:
        pytest.skip("FIX's B8 guard (test_shipped_content_portable.py) is not in this tree yet; "
                    "the local strict scan above stands in for it")
    content_set = guard.CONTENT_SETS.get("key_guides")
    assert content_set is not None, "CONTENT_SETS must hold the key guide data (KGD contract C6)"
    assert content_set.mode == "strict"
    count, findings = guard.check_set("key_guides")
    assert count >= 14 and findings == []


# --------------------------------------------------------------------------- #
# The support matrix links each connector's guide (sign-off S8).
# --------------------------------------------------------------------------- #
def test_support_matrix_links_every_ready_source_guide(guides):
    text = (ROOT / "docs" / "sources" / "support-matrix.md").read_text(encoding="utf-8")
    for guide in _ready(guides):
        if not any(t["surface"] == "source" for t in guide["applies_to"]):
            continue
        assert f"(keys.md#{guide['id']})" in text, guide["id"]
    # A held guide has no section on the page, so the matrix must not link it.
    for guide in guides:
        if guide["status"] == "held":
            assert f"keys.md#{guide['id']}" not in text, guide["id"]


# --------------------------------------------------------------------------- #
# The knowledge corpus (#5) and the generator's imports (#6, #12).
# --------------------------------------------------------------------------- #
def test_guide_pages_are_in_the_knowledge_corpus():
    corpus = json.loads((ROOT / "backend" / "app" / "knowledge" / "app_docs.json").read_text(encoding="utf-8"))
    pages = corpus["pages"]
    assert "sources/keys.md" in pages
    assert "administration/keys.md" in pages
    chunks = json.dumps(corpus["chunks"]) if "chunks" in corpus else json.dumps(corpus)
    assert "Create a read-only Elasticsearch API key" in chunks
    assert "Create an abuse.ch Auth-Key" in chunks


def _imports(path: Path) -> set[str]:
    tree = ast.parse(path.read_text(encoding="utf-8"))
    names = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            names |= {alias.name.split(".")[0] for alias in node.names}
        elif isinstance(node, ast.ImportFrom) and node.level == 0 and node.module:
            names.add(node.module.split(".")[0])
    return names


def test_generator_imports_only_stdlib():
    for script in (GENERATOR_PATH, ROOT / "scripts" / "build_release_notes.py",
                   ROOT / "scripts" / "check_guide_links.py"):
        imported = _imports(script) - {"__future__", "build_key_guides"}
        assert imported <= set(sys.stdlib_module_names), (script.name, imported - set(sys.stdlib_module_names))
    source = GENERATOR_PATH.read_text(encoding="utf-8")
    # No model call, no network, no backend import: the generator is a file transform.
    for forbidden in ("urllib", "http.client", "socket", "app.", "llm", "gateway"):
        assert forbidden not in _imports(GENERATOR_PATH), forbidden
    assert "spec_from_file_location" in source and "build_release_notes.py" in source
