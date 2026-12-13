"""Round 19 SRC (sources SPEC 4.1): one resolver binds every key to its address.

Each rule of the table, the endpoint normalisation, http with a CA, and the security
property (S17, #1): no saved key ever reaches a changed endpoint and the deployment's
key never reaches a foreign one, checked on the resolved overrides, on the client the
factory builds and on the authorization header that client would send.
"""

from __future__ import annotations

import pytest

from app.config import Secrets, SourceInstance
from app.constants import SourceType
from app.es.client import RealESClient
from app.es.source_connection import (
    endpoint_of,
    parse_url,
    reserved_address,
    resolve_source_connection,
)

DEPLOY = Secrets(es_url="https://elasticsearch:9200", es_api_key="DEPLOY-KEY",
                 es_mgmt_api_key="MGMT-KEY")


def _saved(url: str | None = None, *, configured: list[str] | None = None, **cfg) -> SourceInstance:
    config = dict(cfg)
    if url is not None:
        config["es_url"] = url
    return SourceInstance(id="s1", source_type=SourceType.ELASTICSEARCH, display_name="S1",
                          config=config, configured_secrets=configured or [])


def _auth_header(conn) -> str | None:
    client = RealESClient(DEPLOY.model_copy(update=conn.overrides))
    try:
        return client._ro._headers.get("authorization") if client._ro is not None else None
    finally:
        assert client._mgmt is None  # never the management key at a source address


def test_endpoint_normalisation() -> None:
    assert endpoint_of("https://User:Pw@ES.Example.COM/") == "https://es.example.com:443"
    assert endpoint_of("http://es:9200/path") == "http://es:9200"
    assert endpoint_of("", deployment_url="https://Elasticsearch:9200") == "https://elasticsearch:9200"
    assert endpoint_of("ftp://x") is None
    parsed = parse_url("https://es")
    assert parsed is not None and parsed.port == 443 and parsed.port_defaulted
    assert reserved_address("169.254.169.254") and reserved_address("fd00:ec2::254")
    assert not reserved_address("10.0.0.1") and not reserved_address("elasticsearch")


def test_rule0_demo() -> None:
    conn = resolve_source_connection(deployment=DEPLOY, demo=True)
    assert conn.kind == "demo" and conn.problem is None and not conn.sends_key


def test_rule1_key_lost_never_falls_back() -> None:
    saved = _saved("https://es.corp:9200", configured=["es_api_key"])
    conn = resolve_source_connection(deployment=DEPLOY, saved=saved, saved_secrets={})
    assert conn.problem == ("credential_lost", "Its key was lost when the backend restarted. Enter it again.")
    assert not conn.overrides and conn.lost_secrets == ("es_api_key",)
    # On the deployment's own address too: a lost key is never replaced by another.
    saved_blank = _saved(None, configured=["es_api_key"])
    lost = resolve_source_connection(deployment=DEPLOY, saved=saved_blank, saved_secrets={})
    assert lost.problem and lost.problem[0] == "credential_lost"
    # A draft that enters it again is fine.
    again = resolve_source_connection(deployment=DEPLOY, saved=saved, saved_secrets={},
                                      draft_secrets={"es_api_key": "NEW"})
    assert again.problem is None and again.key_origin == "draft"


def test_rule2_saved_blank_url_uses_the_shared_client() -> None:
    conn = resolve_source_connection(deployment=DEPLOY, saved=_saved(None, data_view_pattern="x-*"))
    assert conn.kind == "deployment" and conn.inherited
    assert conn.endpoint == "https://elasticsearch:9200" and conn.key_origin == "deployment"
    draft = resolve_source_connection(deployment=DEPLOY, config={}, use_deployment=True)
    assert draft.kind == "deployment"


def test_rule3_draft_without_url_contacts_nothing() -> None:
    conn = resolve_source_connection(deployment=DEPLOY, config={"es_verify_certs": True})
    assert conn.problem == ("url_missing", "No Elasticsearch URL is set.")
    assert conn.endpoint is None and not conn.overrides
    os_conn = resolve_source_connection(deployment=DEPLOY, config={}, source_type="opensearch")
    assert os_conn.problem == ("url_missing", "No OpenSearch URL is set.")


def test_rule4_blank_url_with_own_settings_goes_to_the_deployment_address() -> None:
    own_key = resolve_source_connection(deployment=DEPLOY, saved=_saved(None),
                                        saved_secrets={"es_api_key": "OWN"})
    assert own_key.kind == "own" and own_key.key_origin == "saved"
    assert own_key.overrides["es_url"] == "https://elasticsearch:9200"
    assert own_key.overrides["es_api_key"] == "OWN" and own_key.overrides["es_mgmt_api_key"] is None
    tls = resolve_source_connection(deployment=DEPLOY, saved=_saved(None, es_verify_certs=False))
    assert tls.key_origin == "deployment" and tls.overrides["es_api_key"] == "DEPLOY-KEY"
    assert tls.overrides["es_verify_certs"] is False


def test_rule5_url_set_binds_the_key() -> None:
    saved = _saved("https://es.corp:9200")
    conn = resolve_source_connection(deployment=DEPLOY, saved=saved,
                                     saved_secrets={"es_api_key": "SAVED"})
    assert conn.key_origin == "saved" and _auth_header(conn) == "ApiKey SAVED"
    # A source with its own URL and no key never gets the deployment's key (S17).
    nokey = resolve_source_connection(deployment=DEPLOY, saved=saved, saved_secrets={})
    assert nokey.problem == ("credential_missing", "No key is saved for this address.")
    # The deployment's own address may use the deployment's key.
    same = resolve_source_connection(deployment=DEPLOY, saved=_saved("https://ELASTICSEARCH:9200/"))
    assert same.key_origin == "deployment" and _auth_header(same) == "ApiKey DEPLOY-KEY"


def test_saved_key_never_follows_a_draft_to_a_new_address() -> None:
    saved = _saved("https://es.corp:9200")
    for url in ("https://attacker.example:9200", "http://es.corp:9200", "https://es.corp:9201"):
        conn = resolve_source_connection(deployment=DEPLOY, saved=saved,
                                         saved_secrets={"es_api_key": "SAVED"}, config={"es_url": url})
        assert conn.problem is not None and conn.problem[0] == "address_changed", url
        assert conn.problem[1] == ("Enter the API key (read-only) for this address. "
                                   "A saved key is never sent to a new address.")
        assert not conn.overrides and not conn.sends_key
    # The same endpoint written differently keeps the saved key.
    same = resolve_source_connection(deployment=DEPLOY, saved=saved, saved_secrets={"es_api_key": "SAVED"},
                                     config={"es_url": "https://ES.CORP:9200/"})
    assert same.key_origin == "saved" and _auth_header(same) == "ApiKey SAVED"
    # A draft key for the new address is used, and only it.
    drafted = resolve_source_connection(deployment=DEPLOY, saved=saved, saved_secrets={"es_api_key": "SAVED"},
                                        config={"es_url": "https://other:9200"},
                                        draft_secrets={"es_api_key": "DRAFT"})
    assert drafted.key_origin == "draft" and _auth_header(drafted) == "ApiKey DRAFT"


def test_deployment_key_never_reaches_a_foreign_endpoint() -> None:
    for url in ("https://attacker.example:9200", "http://elasticsearch:9200", "https://elasticsearch:443"):
        conn = resolve_source_connection(deployment=DEPLOY, config={"es_url": url})
        assert conn.problem == ("credential_missing", "No key is saved for this address."), url
        assert "DEPLOY-KEY" not in repr(conn.overrides)


def test_http_drops_tls_settings_and_builds() -> None:
    conn = resolve_source_connection(
        deployment=DEPLOY, config={"es_url": "http://es.lab:9200", "es_ca_cert": "/certs/ca.crt",
                                   "es_verify_certs": True},
        draft_secrets={"es_api_key": "K"})
    assert conn.tls_ignored and conn.overrides["es_ca_cert"] is None
    assert _auth_header(conn) == "ApiKey K"  # the client builds (S21)


def test_reserved_and_invalid_addresses_are_problems() -> None:
    reserved = resolve_source_connection(deployment=DEPLOY, config={"es_url": "http://169.254.169.254:80"},
                                         draft_secrets={"es_api_key": "K"})
    assert reserved.problem and reserved.problem[0] == "address_reserved" and not reserved.overrides
    bad = resolve_source_connection(deployment=DEPLOY, config={"es_url": "elasticsearch:9200"},
                                    draft_secrets={"es_api_key": "K"})
    assert bad.problem and bad.problem[0] == "settings_unusable"


@pytest.mark.parametrize("verify", [True, False])
def test_pem_ca_builds_an_ssl_context(verify: bool) -> None:
    import ssl

    # A real CA certificate without a new dependency: certifi's bundle's first one.
    import certifi

    with open(certifi.where(), encoding="utf-8") as fh:
        text = fh.read()
    first = text[text.index("-----BEGIN CERTIFICATE-----"): text.index("-----END CERTIFICATE-----") + 25]
    client = RealESClient(Secrets(es_url="https://es.corp:9200", es_api_key="K", es_ca_cert=first,
                                  es_verify_certs=verify))
    node = client._ro.transport.node_pool.all()[0]
    ctx = node.config.ssl_context
    assert ctx is not None
    assert ctx.check_hostname is verify
    assert (ctx.verify_mode == ssl.CERT_NONE) is (not verify)


def test_unloadable_pem_raises_a_plain_reason() -> None:
    with pytest.raises(ValueError, match="The CA certificate could not be loaded"):
        RealESClient(Secrets(es_url="https://es.corp:9200", es_api_key="K",
                             es_ca_cert="-----BEGIN CERTIFICATE-----\nnot base64\n-----END CERTIFICATE-----"))


# --------------------------------------------------------------------------- #
# SEC-1: the address compared is the address the driver connects to
# --------------------------------------------------------------------------- #
def _node(conn):
    client = RealESClient(DEPLOY.model_copy(update=conn.overrides))
    return client._ro.transport.node_pool.all()[0].config


@pytest.mark.parametrize("url", [
    "https://attacker.example\\@elasticsearch:9200",
    "https://attacker.example\\@es.corp:9200",
    "https://169.254.169.254\\@es.corp:9200",
    "https://attacker.example @es.corp:9200",
    "https://attacker.example\t@es.corp:9200",
    "https://es.corp:9200\x00",
    "https://es%2ecorp:9200",
])
def test_an_address_read_two_ways_is_never_used(url: str) -> None:
    """A URL ``urlsplit`` reads as the deployment's or the saved address while the driver
    reads another host (a backslash before ``@``) never carries a key anywhere."""
    assert parse_url(url) is None and endpoint_of(url) is None
    # The deployment's key: the resolver must not attach it.
    dep = resolve_source_connection(deployment=DEPLOY, config={"es_url": url})
    assert dep.problem is not None and dep.problem[0] == "settings_unusable", url
    assert not dep.overrides and not dep.sends_key and "DEPLOY-KEY" not in repr(dep)
    # A saved key on its own address: a draft naming the ambiguous form gets nothing.
    saved = _saved("https://es.corp:9200")
    drafted = resolve_source_connection(deployment=DEPLOY, saved=saved, saved_secrets={"es_api_key": "SAVED"},
                                        config={"es_url": url})
    assert drafted.problem is not None and not drafted.overrides and not drafted.sends_key
    # A source stored with such a URL (the poller, browse) gets nothing either.
    stored = resolve_source_connection(deployment=DEPLOY, saved=_saved(url),
                                       saved_secrets={"es_api_key": "SAVED"})
    assert stored.problem is not None and stored.problem[0] == "settings_unusable"
    assert not stored.overrides and not stored.sends_key


def test_the_backslash_form_names_its_problem() -> None:
    conn = resolve_source_connection(deployment=DEPLOY, config={"es_url": "https://a.example\\@es.corp:9200"},
                                     draft_secrets={"es_api_key": "K"})
    sentence = ("The URL cannot be used: its address can be read more than one way. "
                "Remove any backslash, space or unusual character from it.")
    assert conn.problem == ("settings_unusable", sentence)


@pytest.mark.parametrize("url", [
    "https://elasticsearch:9200",
    "https://ELASTICSEARCH:9200/",
    "https://reader:pw@es.corp:9200/prefix/",
    "https://u:p@ss@b.example:8443/p",
    "https://attacker.example#@es.corp:9200",
    "https://es.corp",
    "http://es.lab:9200",
    "https://[2001:db8::1]:9200",
])
def test_the_driver_connects_to_the_endpoint_compared(url: str) -> None:
    """For every URL the resolver accepts, the client the overrides build connects to
    exactly the endpoint the checks compared, with no userinfo in the driver URL."""
    for conn in (
        resolve_source_connection(deployment=DEPLOY, config={"es_url": url}, draft_secrets={"es_api_key": "K"}),
        resolve_source_connection(deployment=DEPLOY, saved=_saved(url), saved_secrets={"es_api_key": "K"}),
    ):
        assert conn.problem is None, url
        assert "@" not in conn.overrides["es_url"]
        node = _node(conn)
        host = f"[{node.host}]" if ":" in node.host else node.host
        assert f"{node.scheme}://{host}:{node.port}" == conn.endpoint, url


def test_the_deployment_key_reaches_only_the_deployment_node() -> None:
    same = resolve_source_connection(deployment=DEPLOY, config={"es_url": "https://Elasticsearch:9200"})
    assert same.key_origin == "deployment"
    node = _node(same)
    assert (node.host, node.port) == ("elasticsearch", 9200)


# --------------------------------------------------------------------------- #
# SEC-4: a link-local address written as IPv4-mapped IPv6
# --------------------------------------------------------------------------- #
@pytest.mark.parametrize("host", ["::ffff:169.254.169.254", "::ffff:a9fe:a9fe", "[::ffff:169.254.169.254]"])
def test_a_mapped_link_local_address_is_reserved(host: str) -> None:
    assert reserved_address(host)


def test_a_mapped_metadata_url_is_never_contacted() -> None:
    conn = resolve_source_connection(deployment=DEPLOY, config={"es_url": "https://[::ffff:169.254.169.254]:80"},
                                     draft_secrets={"es_api_key": "K"})
    assert conn.problem is not None and conn.problem[0] == "address_reserved"
    assert not conn.overrides and not conn.sends_key
    assert not reserved_address("::ffff:10.0.0.1") and not reserved_address("2001:db8::1")


#: 169.254.169.254 written as numbers the system resolver reads, not as four decimals.
NUMERIC_METADATA_URLS = [
    "http://2852039166:80",
    "http://0xa9fea9fe:80",
    "http://0251.0376.0251.0376:80",
    "http://169.254.43518:80",
    "http://0xa9.0xfe.0xa9.0xfe:80",
    "http://169.254.169.254.:80",
]


@pytest.mark.parametrize("url", NUMERIC_METADATA_URLS)
def test_a_numeric_metadata_address_in_another_form_is_never_contacted(url: str) -> None:
    """SEC-4: ``ipaddress`` reads ``2852039166`` as a name while the driver's resolver
    connects to 169.254.169.254, so such a form is never used, with or without a key."""
    sentence = ("The URL cannot be used: its address is a number in an unusual form. "
                "Write an IPv4 address as four numbers separated by dots, for example 10.0.0.5.")
    assert parse_url(url) is None and endpoint_of(url) is None
    drafted = resolve_source_connection(deployment=DEPLOY, config={"es_url": url},
                                        draft_secrets={"es_api_key": "K"})
    assert drafted.problem == ("settings_unusable", sentence), url
    assert not drafted.overrides and not drafted.sends_key
    stored = resolve_source_connection(deployment=DEPLOY, saved=_saved(url), saved_secrets={"es_api_key": "K"})
    assert stored.problem is not None and stored.problem[0] == "settings_unusable"
    assert not stored.overrides and not stored.sends_key
    host = url.split("//", 1)[1].rsplit(":", 1)[0]
    assert reserved_address(host), host


def test_a_usual_address_or_name_is_still_used() -> None:
    for url in ("https://10.0.0.5:9200", "https://cafe.be:9200", "https://es-01:9200", "https://1e100.net"):
        conn = resolve_source_connection(deployment=DEPLOY, config={"es_url": url}, draft_secrets={"es_api_key": "K"})
        assert conn.problem is None and conn.overrides["es_api_key"] == "K", url
    assert not reserved_address("elasticsearch") and not reserved_address("167772165")
