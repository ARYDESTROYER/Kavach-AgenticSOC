"""Round 21 (FIX-D14, B8): shipped content carries no environment specifics.

The runbook library, the hunt library and use cases, the Help Center pages the knowledge
corpus is built from, the knowledge maps and the release notes ship with every deployment and
reach people and models as they are. An address, host name, organisation name or e-mail
address from the environment they were written in would read as a fact about the reader's own
network, so this guard fails the build when one appears. Fixtures, evaluation corpora and the
Demo generators are out of its scope.

Rules (every set):

1. IP literals, IPv4 and IPv6, validated with ``ipaddress`` (a version such as ``8.19.12`` or
   a time such as ``12:30:45`` is not an address). The documentation ranges (192.0.2.0/24,
   198.51.100.0/24, 203.0.113.0/24, 2001:db8::/32), loopback and the unspecified address are
   allowed everywhere. A private (RFC 1918, ``fc00::/7``), shared (100.64.0.0/10) or
   link-local (169.254.0.0/16, ``fe80::/10``) address is forbidden in a ``strict`` set and,
   in an ``examples`` set, allowed only inside code (a copyable example). Any other public
   address is forbidden everywhere. Reserved, multicast and broadcast values (a netmask such
   as 255.255.255.0) name no host and are not checked.
2. Host names ending in ``.local``, ``.lan``, ``.corp``, ``.internal``, ``.intranet``,
   ``.localdomain`` or ``.home.arpa`` are forbidden, except ``host.docker.internal``.
3. The Demo organisation's name is forbidden everywhere, under ``.example`` too.
4. E-mail addresses are forbidden unless the domain is ``example.com``, ``example.org``,
   ``example.net`` or ends with ``.example``, ``.test`` or ``.invalid``.

Code is decided per page or per string: a fenced block runs from its fence to the closing
fence (or the end); an inline span runs from a run of backticks to the next run of the same
length within its paragraph; a backtick with no closing run is prose.

A hit is fixed in the content, never allowlisted by literal. ``CONTENT_SETS`` is a module
level mapping so a later package adds its own files (a guide library joins as ``strict``).
"""

from __future__ import annotations

import ipaddress
import json
import re
import tomllib
from collections.abc import Callable, Iterable, Iterator
from dataclasses import dataclass
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
BACKEND = ROOT / "backend"
DOCS = ROOT / "docs"

ADVICE = {
    "address": ("Use a documentation range address, 192.0.2.0/24, 198.51.100.0/24, "
                "203.0.113.0/24 or 2001:db8::/32, or put the example in code."),
    "public": ("Use a documentation range address, 192.0.2.0/24, 198.51.100.0/24, "
               "203.0.113.0/24 or 2001:db8::/32."),
    "host": "Use a name under a reserved domain such as example.com or a .example name.",
    "organisation": "Name no organisation from the Demo; describe it in general words.",
    "email": "Use an address at example.com, example.org or example.net.",
}

RULE_NAMES = {
    "address": "a private, shared or link-local address outside code",
    "public": "a public address",
    "host": "an internal host name",
    "organisation": "the Demo organisation's name",
    "email": "an e-mail address outside the example domains",
}

# --------------------------------------------------------------------------- #
# Content sets
# --------------------------------------------------------------------------- #


@dataclass(frozen=True)
class Document:
    """One unit of shipped text: a file, or one string value of a JSON file."""

    content_set: str
    where: str          # the file to fix (and, for JSON, the value's path)
    text: str


@dataclass(frozen=True)
class ContentSet:
    mode: str                                   # "strict" or "examples"
    documents: Callable[[], Iterator[Document]]


def _files(name: str, patterns: Iterable[str]) -> Iterator[Document]:
    for pattern in patterns:
        for path in sorted(ROOT.glob(pattern)):
            yield Document(name, path.relative_to(ROOT).as_posix(), path.read_text(encoding="utf-8"))


def _json_strings(value: object, trail: str = "") -> Iterator[tuple[str, str]]:
    if isinstance(value, str):
        yield trail, value
    elif isinstance(value, dict):
        for key, item in value.items():
            yield from _json_strings(item, f"{trail}.{key}" if trail else str(key))
    elif isinstance(value, list):
        for index, item in enumerate(value):
            yield from _json_strings(item, f"{trail}[{index}]")


def _json_documents(name: str, patterns: Iterable[str]) -> Iterator[Document]:
    for pattern in patterns:
        for path in sorted(ROOT.glob(pattern)):
            data = json.loads(path.read_text(encoding="utf-8"))
            rel = path.relative_to(ROOT).as_posix()
            for trail, text in _json_strings(data):
                yield Document(name, f"{rel} {trail}", text)


def _toml_documents(name: str, patterns: Iterable[str]) -> Iterator[Document]:
    """Every string value of each parsed TOML file, one document each (KGD contract C6)."""
    for pattern in patterns:
        for path in sorted(ROOT.glob(pattern)):
            data = tomllib.loads(path.read_text(encoding="utf-8"))
            rel = path.relative_to(ROOT).as_posix()
            for trail, text in _json_strings(data):
                yield Document(name, f"{rel} {trail}", text)


#: The corpus build removes image syntax per line (``scripts/build_app_knowledge.py``
#: ``IMAGE_RE``), so an alt text, which describes its screenshot, never reaches the corpus.
_IMAGE_RE = re.compile(r"!\[[^\]]*\]\([^)]*\)")


def corpus_pages() -> list[str]:
    """The Markdown pages the knowledge corpus is built from (``app_docs.json`` ``pages``)."""
    data = json.loads((BACKEND / "app" / "knowledge" / "app_docs.json").read_text(encoding="utf-8"))
    return sorted(data["pages"])


def _help_pages() -> Iterator[Document]:
    for page in corpus_pages():
        path = DOCS / page
        text = "\n".join(_IMAGE_RE.sub("", line) for line in path.read_text(encoding="utf-8").splitlines())
        yield Document("help_pages", f"docs/{page}", text)


CONTENT_SETS: dict[str, ContentSet] = {
    "runbooks": ContentSet("strict", lambda: _files("runbooks", ["backend/app/runbooks/library/*.md"])),
    "hunts": ContentSet("strict", lambda: _files("hunts", [
        "backend/app/hunts/library/*.toml", "backend/app/hunts/usecases/*.toml"])),
    "help_pages": ContentSet("examples", _help_pages),
    "knowledge_maps": ContentSet("examples", lambda: _json_documents("knowledge_maps", [
        "backend/app/knowledge/aliases.json", "backend/app/knowledge/console_map.json"])),
    "release_notes": ContentSet("examples", lambda: _json_documents("release_notes", [
        "docs/releases/notes/*.json"])),
    # Round 21 (KGD contract C6): the key guide data, every string value of each guide.
    "key_guides": ContentSet("strict", lambda: _toml_documents("key_guides", [
        "docs/guides/keys/*.toml"])),
}

# --------------------------------------------------------------------------- #
# Code and prose
# --------------------------------------------------------------------------- #
_FENCE_RE = re.compile(r"^\s{0,3}(`{3,}|~{3,})")
_TICKS_RE = re.compile(r"`+")


def _inline_parts(paragraph: str) -> Iterator[tuple[str, bool]]:
    """``(text, in_code)`` parts of one paragraph: a run of backticks opens a span that the
    next run of the same length closes; a run with no closing run is prose."""
    pos = 0
    runs = list(_TICKS_RE.finditer(paragraph))
    i = 0
    while i < len(runs):
        opener = runs[i]
        if opener.start() < pos:
            i += 1
            continue
        closer = next((r for r in runs[i + 1:] if len(r.group()) == len(opener.group())), None)
        if closer is None:
            i += 1
            continue
        yield paragraph[pos:opener.start()], False
        yield paragraph[opener.end():closer.start()], True
        pos = closer.end()
        i = runs.index(closer) + 1
    yield paragraph[pos:], False


def parts(text: str) -> Iterator[tuple[str, bool]]:
    """``(text, in_code)`` parts of one document: fenced blocks, then inline spans within
    each paragraph of the prose between them."""
    fence: str | None = None
    prose: list[str] = []

    def flush() -> Iterator[tuple[str, bool]]:
        for paragraph in re.split(r"\n\s*\n", "\n".join(prose)):
            yield from _inline_parts(paragraph)
        prose.clear()

    for line in text.split("\n"):
        match = _FENCE_RE.match(line)
        if fence is None and match:
            yield from flush()
            fence = match.group(1)[0] * len(match.group(1))
            continue
        if fence is not None:
            stripped = line.strip()
            if stripped.startswith(fence) and set(stripped) == {fence[0]}:
                fence = None
            else:
                yield line, True
            continue
        prose.append(line)
    yield from flush()


# --------------------------------------------------------------------------- #
# Rules
# --------------------------------------------------------------------------- #
_ALLOWED_NETS = [ipaddress.ip_network(n) for n in (
    "192.0.2.0/24", "198.51.100.0/24", "203.0.113.0/24", "2001:db8::/32",
    "127.0.0.0/8", "::1/128", "0.0.0.0/32", "::/128",
)]
_PRIVATE_NETS = [ipaddress.ip_network(n) for n in (
    "10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "fc00::/7",
    "100.64.0.0/10", "169.254.0.0/16", "fe80::/10",
)]
_IPV4_RE = re.compile(r"(?<![\w.])(?:\d{1,3}\.){3}\d{1,3}(?!\d)(?!\.\d)")
_IPV6_RE = re.compile(
    r"(?<![\w:.])(?:[0-9A-Fa-f]{0,4}:){2,7}(?:[0-9A-Fa-f]{1,4}|(?:\d{1,3}\.){3}\d{1,3})?(?![\w:])")
_HOST_RE = re.compile(
    r"(?<![\w.-])((?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+"
    r"(?:local|lan|corp|internal|intranet|localdomain|home\.arpa))(?![\w-]|\.[a-z0-9])",
    re.IGNORECASE)
_HOST_ALLOWED = {"host.docker.internal"}
_ORGANISATION_RE = re.compile(r"lumenpay", re.IGNORECASE)
_EMAIL_RE = re.compile(
    r"(?<![\w.%+-])[A-Za-z0-9._%+-]+@((?:[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\.)+[A-Za-z]{2,})(?![\w-])")
_EMAIL_DOMAINS = {"example.com", "example.org", "example.net"}
_EMAIL_SUFFIXES = (".example", ".test", ".invalid")


@dataclass(frozen=True)
class Finding:
    content_set: str
    where: str
    rule: str
    text: str

    def __str__(self) -> str:
        shown = self.text if len(self.text) <= 80 else self.text[:77] + "..."
        return f"[{self.content_set}] {self.where}: {RULE_NAMES[self.rule]} {shown!r}. {ADVICE[self.rule]}"


def _address(token: str) -> ipaddress.IPv4Address | ipaddress.IPv6Address | None:
    try:
        return ipaddress.ip_address(token)
    except ValueError:
        return None


def _address_rule(ip: ipaddress.IPv4Address | ipaddress.IPv6Address, *, mode: str, in_code: bool) -> str | None:
    if any(ip in net for net in _ALLOWED_NETS if net.version == ip.version):
        return None
    if any(ip in net for net in _PRIVATE_NETS if net.version == ip.version):
        return None if (mode == "examples" and in_code) else "address"
    if ip.is_global and not ip.is_multicast:
        return "public"
    return None


def check_text(text: str, *, mode: str, content_set: str = "synthetic", where: str = "-") -> list[Finding]:
    """Every finding in one document."""
    found: list[Finding] = []
    for part, in_code in parts(text):
        for match in _IPV4_RE.finditer(part):
            ip = _address(match.group())
            rule = _address_rule(ip, mode=mode, in_code=in_code) if ip is not None else None
            if rule:
                found.append(Finding(content_set, where, rule, match.group()))
        for match in _IPV6_RE.finditer(part):
            if match.group().count(":") < 2:
                continue
            ip = _address(match.group())
            rule = _address_rule(ip, mode=mode, in_code=in_code) if ip is not None else None
            if rule:
                found.append(Finding(content_set, where, rule, match.group()))
        for match in _HOST_RE.finditer(part):
            if match.group(1).lower() not in _HOST_ALLOWED:
                found.append(Finding(content_set, where, "host", match.group(1)))
        for match in _ORGANISATION_RE.finditer(part):
            start = max(0, match.start() - 20)
            found.append(Finding(content_set, where, "organisation", part[start:match.end() + 20]))
        for match in _EMAIL_RE.finditer(part):
            domain = match.group(1).lower()
            if domain in _EMAIL_DOMAINS or domain.endswith(_EMAIL_SUFFIXES):
                continue
            if _ORGANISATION_RE.search(domain) is None:  # the organisation rule already says it
                found.append(Finding(content_set, where, "email", match.group()))
    return found


def check_set(name: str) -> tuple[int, list[Finding]]:
    content = CONTENT_SETS[name]
    documents = list(content.documents())
    findings: list[Finding] = []
    for document in documents:
        findings.extend(check_text(document.text, mode=content.mode, content_set=name, where=document.where))
    return len(documents), findings


def _assert_clean(name: str) -> None:
    count, findings = check_set(name)
    assert count > 0, f"the {name} set scanned nothing"
    assert not findings, "\n".join(str(f) for f in findings)


# --------------------------------------------------------------------------- #
# Tests
# --------------------------------------------------------------------------- #
def test_runbook_library_has_no_environment_specifics() -> None:
    _assert_clean("runbooks")


def test_hunt_library_and_use_cases_have_no_environment_specifics() -> None:
    _assert_clean("hunts")


def test_help_center_pages_have_examples_only_in_code() -> None:
    _assert_clean("help_pages")


def test_knowledge_maps_have_no_environment_specifics() -> None:
    _assert_clean("knowledge_maps")


def test_release_notes_have_no_environment_specifics() -> None:
    _assert_clean("release_notes")


def test_key_guides_have_no_environment_specifics() -> None:
    _assert_clean("key_guides")
    files = {d.where.split(" ", 1)[0] for d in CONTENT_SETS["key_guides"].documents()}
    assert files == {p.relative_to(ROOT).as_posix() for p in (DOCS / "guides" / "keys").glob("*.toml")}


def test_a_toml_finding_names_the_guide_and_its_value(tmp_path, monkeypatch) -> None:
    guide = tmp_path / "docs" / "guides" / "keys" / "sample.toml"
    guide.parent.mkdir(parents=True)
    guide.write_text('id = "sample"\n[[steps]]\ntext = "Open https://es01.corp:9200 first."\n', encoding="utf-8")
    monkeypatch.setitem(globals(), "ROOT", tmp_path)  # the module global the helper reads
    documents = list(_toml_documents("key_guides", ["docs/guides/keys/*.toml"]))
    assert [d.where for d in documents] == ["docs/guides/keys/sample.toml id",
                                            "docs/guides/keys/sample.toml steps[0].text"]
    findings = [f for d in documents for f in check_text(d.text, mode="strict", content_set="key_guides",
                                                       where=d.where)]
    assert [f.rule for f in findings] == ["host"]
    assert "docs/guides/keys/sample.toml steps[0].text" in str(findings[0])


def test_the_scanned_pages_are_the_corpus_pages() -> None:
    pages = corpus_pages()
    assert len(pages) > 20
    scanned = [d.where for d in CONTENT_SETS["help_pages"].documents()]
    assert scanned == [f"docs/{page}" for page in pages]
    for page in pages:
        assert (DOCS / page).is_file(), page


def _rules(text: str, mode: str = "examples") -> list[str]:
    return [f.rule for f in check_text(text, mode=mode)]


@pytest.mark.parametrize(("text", "mode", "expected"), [
    # Addresses: documentation ranges, loopback and unspecified pass everywhere.
    ("Send to 192.0.2.16 or 203.0.113.9 or 2001:db8::5.", "strict", []),
    ("Bind 0.0.0.0 and call 127.0.0.1 or ::1.", "strict", []),
    # Versions and times are not addresses.
    ("Version 8.19.12 at 12:30:45, update 0.2.1.2026-12-r20.", "strict", []),
    # A private address is an example only in code, and never in a strict set.
    ("Open a case for 10.40.1.16?", "examples", ["address"]),
    ("Set `ES_URL=http://10.40.1.16:9200` first.", "examples", []),
    ("Set `ES_URL=http://10.40.1.16:9200` first.", "strict", ["address"]),
    ("```\ncurl http://192.168.1.20:9200\n```", "examples", []),
    ("```\ncurl http://192.168.1.20:9200", "examples", []),  # fenced to the end
    ("A host at 172.20.0.4 runs it.", "examples", ["address"]),
    ("Shared 100.64.3.2 and link-local 169.254.10.1.", "examples", ["address", "address"]),
    ("IPv6 fd12:3456::1 and fe80::1ff:fe23:4567:890a.", "examples", ["address", "address"]),
    ("`fd12:3456::1`", "examples", []),
    # An unclosed backtick is prose, so what follows it is checked as prose.
    ("A lone ` mark before 10.1.2.3 here.", "examples", ["address"]),
    # Public addresses are forbidden even in code.
    ("`8.8.8.8` and 2606:4700::1111", "examples", ["public", "public"]),
    # Netmasks and multicast values name no host.
    ("Mask 255.255.255.0 and 224.0.0.1.", "strict", []),
    # Internal host suffixes.
    ("Reach es01.corp or kibana.local or nas.home.arpa.", "examples", ["host", "host", "host"]),
    ("`build.internal` and siem.lan", "examples", ["host", "host"]),
    ("Use host.docker.internal from the container.", "strict", []),
    ("Domains like updates-win-sync.example are fine.", "strict", []),
    # The Demo organisation's name, under .example too.
    ("Reach lumenpay.example or LumenPay.", "examples", ["organisation", "organisation"]),
    ("Write to admin@lumenpay.example.", "examples", ["organisation"]),
    # E-mail domains.
    ("Write to ops@example.com, a@b.example, c@d.test or e@f.invalid.", "strict", []),
    ("Write to analyst@contoso.com.", "examples", ["email"]),
    ("`git@github.com:org/repo`", "examples", ["email"]),
])
def test_the_guard_catches_each_kind(text: str, mode: str, expected: list[str]) -> None:
    assert _rules(text, mode) == expected


def test_a_finding_names_the_file_and_what_to_use() -> None:
    finding = check_text("Open a case for 10.40.1.16?", mode="examples",
                         content_set="help_pages", where="docs/analyst/page.md")[0]
    message = str(finding)
    assert "[help_pages] docs/analyst/page.md" in message
    assert "10.40.1.16" in message
    assert "192.0.2.0/24" in message and "put the example in code" in message
