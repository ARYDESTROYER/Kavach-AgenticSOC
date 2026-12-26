#!/usr/bin/env python3
"""Build the key guides ("Where do I find this?") from ``docs/guides/keys/*.toml``.

Round 21 KGD (KGD-D1 to KGD-D27). Every guide is one TOML file, schema 1, that says where
to create or find a key, token or address and where it goes in Agentic SOC: numbered text
steps (complete on their own), optional code, optional figures, official links and the
date the steps were last checked. This stdlib-only script validates every file and writes:

``docs/assets/guides/<guide-id>/<frame-id>-{light,dark}.svg``
    Schematic drawings of the vendor's screen, generated from the frame data in two
    themes. Never a vendor screenshot or logo (KGD-D2); every drawing says so.
``docs/sources/keys.md`` and ``docs/administration/keys.md``
    The Help Center pages, Where to find source keys and Where to find other keys.
``webui/src/soc/key-guides/guides.gen.json`` and ``guide-index.gen.json``
    The Console's data: the guides for the lazy panel and a small index for the triggers
    (each guide's title and Help Center path once, then one ``[surface, id, field, guide]``
    row per target). They live under ``webui/src`` because the Web image's build stage
    copies only ``webui/`` and cannot read ``docs/``.

Console pictures (``console`` figures) are crops of this Console from the screenshot
pipeline's fresh scene (``scripts/screenshots/manifest.json``, outputs under
``docs/assets/guides/console/``); this script reads their WebP headers and never writes
them.

The guide data is trusted repository content, but it is plain text all the same: the
rules of ``build_release_notes.check_text`` apply (no markup, no raw URL, no hidden
character, no em or en dash, never "playbook" or "Round"), plus no ``tlsoc`` outside a
``TLSOC_`` environment variable name. Step text may carry ``**UI name**`` and `` `code` ``
marks, nothing else. Code bodies and drawing values follow the code rules instead:
printable ASCII, bounded, no credential-shaped value.

The output is deterministic and never depends on today's date, so a re-run on an
unchanged tree rewrites identical bytes. ``--check`` renders in memory and fails, naming
each problem, when the data is invalid, an output is missing or differs, a stale drawing
sits under ``docs/assets/guides/`` or a console picture is not used by any ready guide.
``--today`` sets the date the age warning uses (a ready guide checked more than 180 days
earlier prints a warning and still passes); ``--root`` points at another tree (tests).
"""

from __future__ import annotations

import argparse
import datetime as _dt
import html
import importlib.util
import json
import os
import re
import sys
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
GENERATOR = "scripts/build_key_guides.py"
SCHEMA = 1
#: The index's own shape (review KGD2-C1): each guide's title and Help Center path once, then
#: one compact row per target, so the hosts' shared chunk carries no repeated text.
INDEX_SCHEMA = 2

GUIDE_DIR = Path("docs/guides/keys")
ASSET_DIR = Path("docs/assets/guides")
CONSOLE_DIR = ASSET_DIR / "console"
PAGE_OUTPUTS = {
    "sources": Path("docs/sources/keys.md"),
    "administration": Path("docs/administration/keys.md"),
}
GUIDES_JSON = Path("webui/src/soc/key-guides/guides.gen.json")
INDEX_JSON = Path("webui/src/soc/key-guides/guide-index.gen.json")
SCREENSHOT_MANIFEST = Path("scripts/screenshots/manifest.json")

# --------------------------------------------------------------------------- #
# Limits (KGD SPEC 5.1 to 5.4).
# --------------------------------------------------------------------------- #
ID_RE = re.compile(r"^[a-z0-9][a-z0-9-]{2,47}$")
FRAME_ID_RE = re.compile(r"^[a-z0-9][a-z0-9-]{0,31}$")
ROW_ID_RE = re.compile(r"^[a-z0-9][a-z0-9-]{0,31}$")
SHOT_ID_RE = re.compile(r"^[a-z0-9][a-z0-9-]{0,63}$")
STATUSES = ("ready", "held")
PAGES = ("sources", "administration")
SURFACES = ("source", "enrichment", "secret", "notification", "sso")
LANGUAGES = ("json", "bash", "yaml", "http", "text")
SSO_FIELDS = ("client_id", "client_secret", "tenant")
AGE_DAYS = 180

#: Official documentation hosts a link may point at (KGD SPEC 5.2). A new host is a
#: reviewed edit to this constant.
LINK_HOSTS = frozenset({
    "www.elastic.co", "docs.opensearch.org", "documentation.wazuh.com", "docs.virustotal.com",
    "docs.abuseipdb.com", "abuse.ch", "threatfox.abuse.ch", "bazaar.abuse.ch", "urlhaus.abuse.ch",
    "docs.greynoise.io", "help.openai.com", "platform.openai.com", "platform.claude.com",
    "learn.microsoft.com", "support.microsoft.com", "support.google.com", "docs.fluentbit.io",
    "vector.dev",
})

CODE_MAX_CHARS = 2_000
CODE_MAX_LINES = 40
CODE_MAX_COLUMNS = 100
SVG_MAX_BYTES = 16_384
GUIDE_IMAGES_MAX_BYTES = 614_400
ALL_IMAGES_MAX_BYTES = 4_194_304
WEBP_MAX_BYTES = 250_000
WEBP_MAX_WIDTH = 2_880
CONSOLE_BOX = [608, 380]
CONSOLE_SCALE = 2
#: A Console picture's title, like a drawing's: its step, then what it shows (review KX-15).
CONSOLE_TITLE_RE = re.compile(r"^Step (\d+): \S")

#: A credential-shaped code line (KGD SPEC 5.1): refused unless its value is a placeholder.
CREDENTIAL_RE = re.compile(
    r"(?i)(api[_-]?key|token|secret|password)\s*[:=]\s*[\"']?([A-Za-z0-9+/_-]{20,})")
CODE_PLACEHOLDERS = frozenset({"YOUR_TOKEN", "YOUR_KEY"})
#: The two drawing placeholders a long base64-shaped frame value may be (KGD SPEC 5.1).
FRAME_PLACEHOLDERS = frozenset({"dGhpcyBpcyBhbiBleGFtcGxlIGtleQ==", "0123456789abcdef0123456789abcdef"})
BASE64_RE = re.compile(r"^[A-Za-z0-9+/=_-]{20,}$")
TLSOC_RE = re.compile(r"tlsoc", re.IGNORECASE)
ENV_NAME_RE = re.compile(r"TLSOC_[A-Z0-9_]+")
CALLOUT_RE = re.compile(r"\((\d{1,2})\)")
ALT_OPENERS = ("image of", "picture of", "photo of", "screenshot of")
#: American spellings, the same list as the Console copy guard
#: (``webui/src/soc/__tests__/copy-spelling.guard.test.ts``, ``AMERICAN``): guide text is
#: Console copy too, and that guard reads only source files, never the generated JSON.
AMERICAN_RE = (
    re.compile(r"\b(customiz|normaliz|summariz|prioritiz|organiz|recogniz|analyz|authoriz|visualiz|standardiz"
               r"|optimiz)(e|es|ed|ing|ation|ations)\b", re.IGNORECASE),
    re.compile(r"\bcolor(s|ed|ing)?\b", re.IGNORECASE),
    re.compile(r"\bbehavior(s|al)?\b", re.IGNORECASE),
    re.compile(r"Demo Mode"),
)

# --------------------------------------------------------------------------- #
# Drawing geometry (KGD SPEC 5.3), integer CSS pixels.
# --------------------------------------------------------------------------- #
WIDTH = 640
TOP_BAR = 36
MENU_WIDTH = 216
CONTENT_START = 24
CONTENT_START_MENU = 236
CONTENT_END = 604
GUTTER_X = 622
MENU_CALLOUT_X = 202
FIRST_ROW_Y = TOP_BAR + 16
HEADING_HEIGHT = 32
ROW_GAP = 8
BOTTOM_PAD = 32
MIN_HEIGHT = 240
MAX_HEIGHT = 560
RADIUS = 11
CALLOUT_GAP = 18
MENU_ITEM_HEIGHT = 30
MENU_TOP_PAD = 12
MENU_MAX_ITEMS = 9
MENU_LABEL_MAX = 22
MAX_ROWS = 8
MAX_FRAMES = 6
PATH_MAX_JOINED = 80
VALUE_MAX = 48
BUTTON_LABEL_MAX = 40
HEADING_MAX = 40
NOTE_WRAP = 84
NOTE_WRAP_MENU = 54
NOTE_MAX_LINES = 2
CODE_ROW_COLUMNS = 60
CODE_ROW_COLUMNS_MENU = 48
CODE_ROW_MAX_LINES = 8
ROW_HEIGHTS = {"field": 52, "select": 52, "toggle": 30, "button": 44}
#: Estimated advance per character, in tenths of a pixel (KGD SPEC 5.3). Wider than system
#: sans-serif fonts' average, so real text ends inside the estimate.
CHAR_TENTHS = {"body": 72, "body_bold": 76, "small": 66, "heading": 92, "mono": 72}
BOX_PADDING = 16
BUTTON_PADDING = 32
TOGGLE_LEAD = 44

SANS = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif'
MONO = 'ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace'
MARK = "A drawing, not a screenshot"

#: The fixed two-theme palette (KGD-D3), checked against its contrast bars below.
PALETTE = {
    "light": {
        "bg": "#ffffff", "chrome": "#f1f3f6", "line": "#c9d0da", "text": "#1c2330",
        "muted": "#4d5766", "accent": "#1d4ed8", "accentfg": "#ffffff", "hi": "#e8f0fe",
        "code": "#f6f8fa", "call": "#b45309", "callfg": "#ffffff",
    },
    "dark": {
        "bg": "#121821", "chrome": "#1a2230", "line": "#3a4558", "text": "#e6ebf2",
        "muted": "#a3aebe", "accent": "#7aa2ff", "accentfg": "#0b1220", "hi": "#1d2a44",
        "code": "#0e141c", "call": "#f59e0b", "callfg": "#111827",
    },
}
#: (foreground, background, minimum ratio): every pair a drawing puts text or a callout on.
CONTRAST_BARS = (
    ("text", "bg", 4.5), ("text", "chrome", 4.5), ("text", "hi", 4.5), ("text", "code", 4.5),
    ("muted", "bg", 4.5), ("muted", "chrome", 4.5),
    ("accentfg", "accent", 4.5),
    ("callfg", "call", 4.5),
    ("call", "bg", 3.0), ("call", "chrome", 3.0),
)

PAGE_TEXT = {
    "sources": {
        "title": "Where to find source keys",
        "description": "Step by step, where to create or find each key, token and address a source needs.",
        "what": "a key, token or address",
    },
    "administration": {
        "title": "Where to find other keys",
        "description": "Where to create the keys for enrichment providers, AI models and Teams alerts.",
        #: Used instead while a ready guide on the page targets single sign-on (the stretch
        #: guides), so the page never promises a guide it does not have.
        "description_sso": ("Where to create the keys for enrichment providers, AI models, Teams alerts and "
                            "single sign-on."),
        "what": "a key or address",
    },
}
GENERATED_COMMENT = "<!-- Generated by scripts/build_key_guides.py from docs/guides/keys; do not edit. -->"
MONTHS = ("January", "February", "March", "April", "May", "June", "July", "August", "September",
          "October", "November", "December")


class GuideError(ValueError):
    """The guide data breaks a rule (the message names the file and the field)."""


class SetupError(RuntimeError):
    """The generator cannot run here (no ``tomllib``, an unreadable folder)."""


# --------------------------------------------------------------------------- #
# The shared plain-text rules and WebP reader of the What's new generator.
# --------------------------------------------------------------------------- #
def _release_notes() -> Any:
    name = "_kgd_build_release_notes"
    if name in sys.modules:
        return sys.modules[name]
    path = Path(__file__).resolve().with_name("build_release_notes.py")
    spec = importlib.util.spec_from_file_location(name, path)
    if spec is None or spec.loader is None:
        raise SetupError(f"cannot load {path}")
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


def _tomllib() -> Any:
    try:
        import tomllib
    except ModuleNotFoundError as exc:  # pragma: no cover (Python 3.11 has it)
        raise SetupError("tomllib is not available; use Python 3.11 or later") from exc
    return tomllib


# --------------------------------------------------------------------------- #
# Field checks.
# --------------------------------------------------------------------------- #
def _where(file: str, path: str) -> str:
    return f"{file}: {path}" if path else file


def check_keys(value: Any, *, file: str, path: str, allowed: set[str], required: set[str]) -> dict:
    where = _where(file, path)
    if not isinstance(value, dict):
        raise GuideError(f"{where}: must be a table")
    unknown = sorted(set(value) - allowed)
    if unknown:
        raise GuideError(f"{where}: unknown keys {unknown}")
    missing = sorted(required - set(value))
    if missing:
        raise GuideError(f"{where}: missing keys {missing}")
    return value


def _mints_tlsoc(text: str) -> bool:
    return bool(TLSOC_RE.search(ENV_NAME_RE.sub("", text)))


def check_plain(value: Any, *, file: str, path: str, low: int, high: int, marks: bool = False,
                prose: bool = True, spelling: bool = True) -> str:
    """A plain-text field: the What's new text rules, the length bounds, the naming rule,
    British spelling and, for step text only, the two inline marks. ``prose`` is false for
    text that never renders as Markdown prose (an alt text, a drawing's own words), where a
    ``*`` such as ``all-logs-*`` is just a character. ``spelling`` is false for the vendor's
    own words (a drawing's labels, an official page's title and publisher), which keep the
    vendor's spelling."""
    notes = _release_notes()
    try:
        notes.check_text(value, file=file, path=path, limit=high)
    except notes.NotesError as exc:
        message = str(exc).replace("; link with `open` or `help` instead", "; put an address in links")
        message = message.replace("the notes are plain text", "guide text is plain text")
        raise GuideError(message) from None
    where = _where(file, path)
    text = str(value)
    if len(text) < low:
        raise GuideError(f"{where}: {len(text)} characters, at least {low}")
    if _mints_tlsoc(text):
        raise GuideError(f"{where}: names tlsoc outside a TLSOC_ environment variable name")
    if "[" in text or "]" in text:
        raise GuideError(f"{where}: contains a square bracket; guide text is plain text")
    if spelling:
        _check_spelling(text, where)
    if marks:
        _check_marks(text, where)
    elif "`" in text or "**" in text:
        raise GuideError(f"{where}: only step text may carry ** or ` marks")
    else:
        _check_no_emphasis(text, where, emphasis=prose)
    return text


def _check_spelling(text: str, where: str) -> None:
    """British spelling in our own words. Code spans and ``**`` labels are left out: a
    command or header keeps its spelling, and a vendor's label keeps the vendor's."""
    words = re.sub(r"\*\*.*?\*\*", " ", re.sub(r"`[^`]*`", " ", text))
    for pattern in AMERICAN_RE:
        match = pattern.search(words)
        if match:
            raise GuideError(f"{where}: {match.group(0)!r} is American spelling; guide text uses British spelling")


def _check_marks(text: str, where: str) -> None:
    """``**UI name**`` and `` `code` ``, balanced and never nested; no other Markdown."""
    outside = re.sub(r"`[^`]*`", "", text)
    if "`" in outside:
        raise GuideError(f"{where}: an unclosed ` marker")
    if outside.count("**") % 2:
        raise GuideError(f"{where}: an unclosed ** marker")
    for bold in re.findall(r"\*\*(.*?)\*\*", outside):
        if not bold.strip() or bold != bold.strip():
            raise GuideError(f"{where}: an empty or padded ** mark")
    code_spans = re.findall(r"`([^`]*)`", text)
    if any("**" in span or not span.strip() for span in code_spans):
        raise GuideError(f"{where}: a nested or empty ` mark")
    if any(re.search(r"\*\*[^*]*`", b) for b in re.findall(r"\*\*.*?\*\*", text)):
        raise GuideError(f"{where}: a ` mark nested in a ** mark")
    _check_no_emphasis(outside.replace("**", ""), where)


def _check_no_emphasis(prose: str, where: str, *, emphasis: bool = True) -> None:
    """No Markdown the Console would not draw, outside code: a single ``*`` or an ``_`` at
    a word edge (emphasis in the Help Center, text in the Console), braces (an attribute
    list) or an HTML entity."""
    if emphasis and "*" in prose:
        raise GuideError(f"{where}: a lone * would render as emphasis; use ** or a ` mark")
    if emphasis and re.search(r"(?<![A-Za-z0-9])_|_(?![A-Za-z0-9])", prose):
        raise GuideError(f"{where}: an _ at a word edge would render as emphasis; put it in a ` mark")
    if "{" in prose or "}" in prose:
        raise GuideError(f"{where}: a brace would read as an attribute list; put it in a ` mark")
    if re.search(r"&#?[A-Za-z0-9]+;", prose):
        raise GuideError(f"{where}: an HTML entity; guide text is plain text")


def check_code_text(value: Any, *, file: str, path: str, max_chars: int, max_lines: int,
                    max_columns: int) -> str:
    """Code bodies and drawing values: printable ASCII and newlines, bounded, no trailing
    space, no ``tlsoc`` outside an environment variable name, no credential-shaped line."""
    where = _where(file, path)
    if not isinstance(value, str) or not value:
        raise GuideError(f"{where}: must be a non-empty string")
    if len(value) > max_chars:
        raise GuideError(f"{where}: {len(value)} characters, at most {max_chars}")
    for character in value:
        if character != "\n" and not (" " <= character <= "~"):
            raise GuideError(f"{where}: U+{ord(character):04X} is not printable ASCII (no tab, no Unicode)")
    lines = value.split("\n")
    if len(lines) > max_lines:
        raise GuideError(f"{where}: {len(lines)} lines, at most {max_lines}")
    for number, line in enumerate(lines, 1):
        if len(line) > max_columns:
            raise GuideError(f"{where}: line {number} has {len(line)} characters, at most {max_columns}")
        if line != line.rstrip():
            raise GuideError(f"{where}: line {number} ends with a space")
        match = CREDENTIAL_RE.search(line)
        if match and match.group(2) not in CODE_PLACEHOLDERS:
            raise GuideError(f"{where}: line {number} holds a credential-shaped value; use YOUR_TOKEN or YOUR_KEY")
    if _mints_tlsoc(value):
        raise GuideError(f"{where}: names tlsoc outside a TLSOC_ environment variable name")
    return value


def check_frame_value(value: Any, *, file: str, path: str, limit: int) -> str:
    text = check_code_text(value, file=file, path=path, max_chars=limit, max_lines=1, max_columns=limit)
    if BASE64_RE.fullmatch(text) and text not in FRAME_PLACEHOLDERS:
        raise GuideError(f"{_where(file, path)}: looks like a real key; use a drawing placeholder")
    return text


def check_int(value: Any, *, file: str, path: str, low: int, high: int) -> int:
    if not isinstance(value, int) or isinstance(value, bool) or not low <= value <= high:
        raise GuideError(f"{_where(file, path)}: must be a whole number from {low} to {high}")
    return value


def check_bool(value: Any, *, file: str, path: str) -> bool:
    if not isinstance(value, bool):
        raise GuideError(f"{_where(file, path)}: must be true or false")
    return value


def check_list(value: Any, *, file: str, path: str, low: int, high: int) -> list:
    if not isinstance(value, list) or not low <= len(value) <= high:
        raise GuideError(f"{_where(file, path)}: must be a list of {low} to {high} entries")
    return value


def check_alt(value: Any, *, file: str, path: str) -> str:
    text = check_plain(value, file=file, path=path, low=40, high=300, prose=False)
    if text.lower().startswith(ALT_OPENERS):
        raise GuideError(f"{_where(file, path)}: an alt text never starts {text.split()[0]} {text.split()[1]}")
    return text


def check_href(value: Any, *, file: str, path: str) -> str:
    """``https``, no user info, no port, no query string, a host in ``LINK_HOSTS``; a
    fragment is allowed (KGD SPEC 5.2)."""
    where = _where(file, path)
    if not isinstance(value, str):
        raise GuideError(f"{where}: must be a string")
    match = re.fullmatch(r"https://([^/?#]+)(/[^?#\s]*)?(#[A-Za-z0-9._-]*)?", value)
    if not match:
        raise GuideError(f"{where}: must be an https address with no query string")
    authority = match.group(1)
    if "@" in authority:
        raise GuideError(f"{where}: must not carry user info")
    if ":" in authority:
        raise GuideError(f"{where}: must not name a port")
    if authority not in LINK_HOSTS:
        raise GuideError(f"{where}: {authority} is not an official documentation host in LINK_HOSTS")
    for character in value:
        if not ("!" <= character <= "~") or character in "<>\"'\\`":
            raise GuideError(f"{where}: an unsafe character in the address")
    return value


# --------------------------------------------------------------------------- #
# Loading and validating the guides.
# --------------------------------------------------------------------------- #
GUIDE_KEYS = {"id", "title", "status", "page", "order", "verified_on", "verified_against", "warnings",
              "see", "applies_to", "links", "steps", "frames"}
GUIDE_REQUIRED = {"id", "title", "status", "page", "order", "verified_on", "verified_against",
                  "applies_to", "steps"}


def load_guides(root: Path, *, today: _dt.date | None = None) -> list[dict[str, Any]]:
    """Every guide, validated, ordered by page, order and id. Held guides are included
    (``status`` says which are ready). Cross-guide rules (``see``, targets) are checked
    here too; a console figure's manifest pair is checked here when one is named."""
    tomllib = _tomllib()
    directory = root / GUIDE_DIR
    if not directory.is_dir():
        raise SetupError(f"{GUIDE_DIR.as_posix()} is not a folder")
    try:
        files = sorted(directory.glob("*.toml"))
    except OSError as exc:  # pragma: no cover
        raise SetupError(f"cannot read {GUIDE_DIR.as_posix()}: {exc}") from exc
    if not files:
        raise GuideError(f"no guide files in {GUIDE_DIR.as_posix()}")
    today = today or _dt.datetime.now(_dt.timezone.utc).date()
    manifest = _load_manifest(root)
    guides = []
    for path in files:
        name = f"{GUIDE_DIR.as_posix()}/{path.name}"
        try:
            data = tomllib.loads(path.read_text(encoding="utf-8"))
        except (tomllib.TOMLDecodeError, UnicodeDecodeError) as exc:
            raise GuideError(f"{name}: does not parse: {exc}") from None
        guides.append(_check_guide(data, path.stem, name, today, manifest, root))
    ids = [g["id"] for g in guides]
    duplicate = sorted({i for i in ids if ids.count(i) > 1})
    if duplicate:
        raise GuideError(f"duplicate guide ids {duplicate}")
    ready = {g["id"]: g for g in guides if g["status"] == "ready"}
    targets: dict[tuple, str] = {}
    for guide in guides:
        for index, ref in enumerate(guide["see"]):
            if ref == guide["id"] or ref not in ready:
                raise GuideError(f"{guide['_file']}: guide.see[{index}]: {ref!r} is not another ready guide")
        if guide["status"] != "ready":
            continue
        for target in guide["applies_to"]:
            key = (target["surface"], target["id"], target["field"])
            if key in targets:
                raise GuideError(
                    f"{guide['_file']}: guide.applies_to: {key} already has the ready guide {targets[key]}")
            targets[key] = guide["id"]
    return sorted(guides, key=lambda g: (PAGES.index(g["page"]), g["order"], g["id"]))


def _check_guide(data: Any, stem: str, file: str, today: _dt.date, manifest: dict, root: Path) -> dict:
    check_keys(data, file=file, path="", allowed={"schema", "guide"}, required={"schema", "guide"})
    if data["schema"] != SCHEMA:
        raise GuideError(f"{file}: schema: must be {SCHEMA}")
    g = check_keys(data["guide"], file=file, path="guide", allowed=GUIDE_KEYS, required=GUIDE_REQUIRED)
    gid = g["id"]
    if not isinstance(gid, str) or not ID_RE.fullmatch(gid):
        raise GuideError(f"{file}: guide.id: must match {ID_RE.pattern}")
    if gid != stem:
        raise GuideError(f"{file}: guide.id: {gid!r} must equal the file name {stem!r}")
    title = check_plain(g["title"], file=file, path="guide.title", low=8, high=80)
    if g["status"] not in STATUSES:
        raise GuideError(f"{file}: guide.status: must be one of {list(STATUSES)}")
    if g["page"] not in PAGES:
        raise GuideError(f"{file}: guide.page: must be one of {list(PAGES)}")
    order = check_int(g["order"], file=file, path="guide.order", low=1, high=999)
    verified_on = g["verified_on"]
    if not isinstance(verified_on, _dt.date) or isinstance(verified_on, _dt.datetime):
        raise GuideError(f"{file}: guide.verified_on: must be a TOML date (YYYY-MM-DD)")
    if verified_on > today:
        raise GuideError(f"{file}: guide.verified_on: {verified_on.isoformat()} is after today")
    verified_against = check_plain(g["verified_against"], file=file, path="guide.verified_against",
                                   low=8, high=120)
    warnings = check_list(g.get("warnings", []), file=file, path="guide.warnings", low=0, high=3)
    warnings = [check_plain(w, file=file, path=f"guide.warnings[{i}]", low=10, high=200)
                for i, w in enumerate(warnings)]
    see = check_list(g.get("see", []), file=file, path="guide.see", low=0, high=3)
    for index, ref in enumerate(see):
        if not isinstance(ref, str) or not ID_RE.fullmatch(ref):
            raise GuideError(f"{file}: guide.see[{index}]: must be a guide id")
    applies_to = [_check_target(t, file=file, path=f"guide.applies_to[{i}]")
                  for i, t in enumerate(check_list(g["applies_to"], file=file, path="guide.applies_to",
                                                   low=1, high=6))]
    surfaces = {t["surface"] for t in applies_to}
    expected_page = "sources" if "source" in surfaces else "administration"
    if g["page"] != expected_page:
        raise GuideError(f"{file}: guide.page: must be {expected_page!r} for these targets")
    links = [_check_link(link, file=file, path=f"guide.links[{i}]")
             for i, link in enumerate(check_list(g.get("links", []), file=file, path="guide.links",
                                                 low=0, high=3))]
    frames_raw = check_list(g.get("frames", []), file=file, path="guide.frames", low=0, high=MAX_FRAMES)
    frames = [_check_frame(f, file=file, path=f"guide.frames[{i}]") for i, f in enumerate(frames_raw)]
    frame_ids = [f["id"] for f in frames]
    if len(set(frame_ids)) != len(frame_ids):
        raise GuideError(f"{file}: guide.frames: frame ids must be unique")
    by_frame = {f["id"]: f for f in frames}
    steps = [_check_step(s, file=file, path=f"guide.steps[{i}]", frames=by_frame, manifest=manifest,
                         root=root, number=i + 1)
             for i, s in enumerate(check_list(g["steps"], file=file, path="guide.steps", low=1, high=8))]
    used = [s["figure"]["frame"] for s in steps if s["figure"] and s["figure"].get("frame")]
    for frame_id in frame_ids:
        if used.count(frame_id) != 1:
            raise GuideError(f"{file}: guide.frames: frame {frame_id!r} must be used by exactly one step")
    return {
        "_file": file, "id": gid, "title": title, "status": g["status"], "page": g["page"],
        "order": order, "verified_on": verified_on, "verified_against": verified_against,
        "warnings": warnings, "see": list(see), "applies_to": applies_to, "links": links,
        "steps": steps, "frames": frames,
    }


def _check_target(value: Any, *, file: str, path: str) -> dict:
    t = check_keys(value, file=file, path=path, allowed={"surface", "id", "field"}, required={"surface", "id"})
    if t["surface"] not in SURFACES:
        raise GuideError(f"{file}: {path}.surface: must be one of {list(SURFACES)}")
    if not isinstance(t["id"], str) or not re.fullmatch(r"[a-z0-9][a-z0-9_]{0,63}", t["id"]):
        raise GuideError(f"{file}: {path}.id: must be an identifier")
    field = t.get("field")
    if field is not None and (not isinstance(field, str) or not re.fullmatch(r"[a-z0-9][a-z0-9_]{0,63}", field)):
        raise GuideError(f"{file}: {path}.field: must be an identifier")
    surface = t["surface"]
    if surface in ("source", "sso") and field is None:
        raise GuideError(f"{file}: {path}.field: required for a {surface} target")
    if surface in ("secret", "notification") and field is not None:
        raise GuideError(f"{file}: {path}.field: not allowed for a {surface} target")
    if surface == "sso" and (t["id"] not in ("google", "microsoft") or field not in SSO_FIELDS):
        raise GuideError(f"{file}: {path}: an sso target is google or microsoft with {list(SSO_FIELDS)}")
    return {"surface": surface, "id": t["id"], "field": field}


def _check_link(value: Any, *, file: str, path: str) -> dict:
    link = check_keys(value, file=file, path=path, allowed={"label", "href", "publisher"},
                      required={"label", "href", "publisher"})
    return {
        "label": check_plain(link["label"], file=file, path=f"{path}.label", low=4, high=80, spelling=False),
        "href": check_href(link["href"], file=file, path=f"{path}.href"),
        "publisher": check_plain(link["publisher"], file=file, path=f"{path}.publisher", low=4, high=60,
                                 spelling=False),
    }


def _check_step(value: Any, *, file: str, path: str, frames: dict, manifest: dict, root: Path,
                number: int) -> dict:
    s = check_keys(value, file=file, path=path, allowed={"text", "code", "figure"}, required={"text"})
    text = check_plain(s["text"], file=file, path=f"{path}.text", low=1, high=600, marks=True)
    code = None
    if "code" in s:
        c = check_keys(s["code"], file=file, path=f"{path}.code", allowed={"language", "body", "patterns"},
                       required={"language", "body"})
        if c["language"] not in LANGUAGES:
            raise GuideError(f"{file}: {path}.code.language: must be one of {list(LANGUAGES)}")
        body = check_code_text(c["body"], file=file, path=f"{path}.code.body", max_chars=CODE_MAX_CHARS,
                               max_lines=CODE_MAX_LINES, max_columns=CODE_MAX_COLUMNS)
        patterns = c.get("patterns")
        if patterns is not None:
            patterns = check_code_text(patterns, file=file, path=f"{path}.code.patterns", max_chars=255,
                                       max_lines=1, max_columns=255)
            if f'["{patterns}"]' not in body:
                raise GuideError(f'{file}: {path}.code.patterns: ["{patterns}"] must appear in the body')
        code = {"language": c["language"], "body": body, "patterns": patterns}
    figure = None
    named = sorted({int(n) for n in CALLOUT_RE.findall(text)})
    if "figure" in s:
        f = s["figure"]
        if not isinstance(f, dict) or ("frame" in f) == ("console" in f):
            raise GuideError(f"{file}: {path}.figure: exactly one of frame or console")
        if "frame" in f:
            check_keys(f, file=file, path=f"{path}.figure", allowed={"frame"}, required={"frame"})
            frame = frames.get(f["frame"])
            if frame is None:
                raise GuideError(f"{file}: {path}.figure.frame: {f['frame']!r} is not a frame of this guide")
            numbers = sorted(c["n"] for c in frame["callouts"])
            if named != numbers:
                raise GuideError(
                    f"{file}: {path}.text: names callouts {named} but frame {frame['id']!r} has {numbers}")
            figure = {"frame": frame["id"]}
        else:
            check_keys(f, file=file, path=f"{path}.figure", allowed={"console", "title", "alt"},
                       required={"console", "title", "alt"})
            shot = f["console"]
            if not isinstance(shot, str) or not SHOT_ID_RE.fullmatch(shot):
                raise GuideError(f"{file}: {path}.figure.console: must be a screenshot pair id")
            title = check_plain(f["title"], file=file, path=f"{path}.figure.title", low=8, high=80, prose=False)
            match = CONSOLE_TITLE_RE.match(title)
            if match is None or int(match.group(1)) != number:
                raise GuideError(
                    f"{file}: {path}.figure.title: must start 'Step {number}: ' and say what the picture shows")
            alt = check_alt(f["alt"], file=file, path=f"{path}.figure.alt")
            if named:
                raise GuideError(f"{file}: {path}.text: names callouts {named}; a Console picture has none")
            images = _console_images(shot, manifest, root, where=f"{file}: {path}.figure.console")
            figure = {"console": shot, "title": title, "alt": alt, "images": images}
    elif named:
        raise GuideError(f"{file}: {path}.text: names callouts {named} but the step has no drawing")
    return {"text": text, "code": code, "figure": figure}


# --------------------------------------------------------------------------- #
# Console pictures (part 2): a fresh-scene screenshot pair under console/.
# --------------------------------------------------------------------------- #
def _load_manifest(root: Path) -> dict:
    path = root / SCREENSHOT_MANIFEST
    if not path.is_file():
        return {}
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise SetupError(f"cannot read {SCREENSHOT_MANIFEST.as_posix()}: {exc}") from exc
    return {t.get("id"): t for t in data.get("targets") or [] if isinstance(t, dict)}


def _console_images(shot: str, manifest: dict, root: Path, *, where: str) -> dict:
    notes = _release_notes()
    images: dict[str, Any] = {}
    for theme in ("light", "dark"):
        target = manifest.get(f"{shot}-{theme}")
        expected_out = f"{CONSOLE_DIR.as_posix()}/{shot}-{theme}.webp"
        if not isinstance(target, dict):
            raise GuideError(f"{where}: {shot}-{theme} is not a target in {SCREENSHOT_MANIFEST.as_posix()}")
        crop = target.get("crop") if isinstance(target.get("crop"), dict) else {}
        if (target.get("scene") != "fresh" or target.get("theme") != theme
                or target.get("out") != expected_out or crop.get("box") != CONSOLE_BOX):
            raise GuideError(
                f"{where}: {shot}-{theme} must be a fresh-scene {theme} target written to {expected_out} "
                f"with the crop box {CONSOLE_BOX}")
        path = root / expected_out
        if not path.is_file():
            raise GuideError(f"{where}: {expected_out} is missing; capture it with scripts/screenshots/take.py")
        data = path.read_bytes()
        if len(data) > WEBP_MAX_BYTES:
            raise GuideError(f"{where}: {expected_out} is {len(data):,} bytes, at most {WEBP_MAX_BYTES:,}")
        try:
            width, height = notes._webp_size(data, expected_out)
        except notes.NotesError as exc:
            raise GuideError(str(exc)) from None
        if width > WEBP_MAX_WIDTH:
            raise GuideError(f"{where}: {expected_out} is {width} pixels wide, at most {WEBP_MAX_WIDTH}")
        images[theme] = {"src": expected_out[len("docs/"):], "width": width // CONSOLE_SCALE,
                         "height": height // CONSOLE_SCALE, "bytes": len(data)}
    return images


# --------------------------------------------------------------------------- #
# Frames: validation and layout.
# --------------------------------------------------------------------------- #
FRAME_KEYS = {"id", "title", "alt", "path", "heading", "menu", "rows", "callouts"}
ROW_KEYS = {
    "field": ({"kind", "id", "label", "value"}, {"kind", "label", "value"}),
    "select": ({"kind", "id", "label", "value"}, {"kind", "label", "value"}),
    "toggle": ({"kind", "id", "label", "on"}, {"kind", "label", "on"}),
    "code": ({"kind", "id", "text"}, {"kind", "text"}),
    "note": ({"kind", "id", "text"}, {"kind", "text"}),
    "button": ({"kind", "id", "label", "primary", "align"}, {"kind", "label"}),
}


def estimate(text: str, style: str) -> int:
    """The estimated width of ``text`` in whole pixels: characters times the style's
    factor, in tenths of a pixel, rounded up. Never a measurement (KGD SPEC 5.3)."""
    return (len(text) * CHAR_TENTHS[style] + 9) // 10


def wrap_words(text: str, width: int) -> list[str] | None:
    """Words packed into lines of at most ``width`` characters; ``None`` when a single
    word is longer than a line."""
    lines: list[str] = []
    current = ""
    for word in text.split(" "):
        if len(word) > width:
            return None
        candidate = f"{current} {word}" if current else word
        if len(candidate) <= width:
            current = candidate
        else:
            lines.append(current)
            current = word
    if current:
        lines.append(current)
    return lines


def _check_frame(value: Any, *, file: str, path: str) -> dict:
    f = check_keys(value, file=file, path=path, allowed=FRAME_KEYS,
                   required={"id", "title", "alt", "path", "rows", "callouts"})
    fid = f["id"]
    if not isinstance(fid, str) or not FRAME_ID_RE.fullmatch(fid):
        raise GuideError(f"{file}: {path}.id: must match {FRAME_ID_RE.pattern}")
    title = check_plain(f["title"], file=file, path=f"{path}.title", low=8, high=80, prose=False)
    alt = check_alt(f["alt"], file=file, path=f"{path}.alt")
    crumbs = check_list(f["path"], file=file, path=f"{path}.path", low=1, high=5)
    crumbs = [check_plain(c, file=file, path=f"{path}.path[{i}]", low=1, high=32, prose=False, spelling=False)
              for i, c in enumerate(crumbs)]
    if len(" / ".join(crumbs)) > PATH_MAX_JOINED:
        raise GuideError(f"{file}: {path}.path: {len(' / '.join(crumbs))} characters joined, at most {PATH_MAX_JOINED}")
    heading = None
    if "heading" in f:
        heading = check_plain(f["heading"], file=file, path=f"{path}.heading", low=1, high=HEADING_MAX, prose=False,
                              spelling=False)
    menu = []
    for index, item in enumerate(check_list(f.get("menu", []), file=file, path=f"{path}.menu", low=0,
                                            high=MENU_MAX_ITEMS)):
        where = f"{path}.menu[{index}]"
        m = check_keys(item, file=file, path=where, allowed={"label", "hot", "id"}, required={"label"})
        label = check_plain(m["label"], file=file, path=f"{where}.label", low=1, high=MENU_LABEL_MAX, prose=False,
                            spelling=False)
        hot = check_bool(m.get("hot", False), file=file, path=f"{where}.hot")
        item_id = m.get("id")
        if item_id is not None and (not isinstance(item_id, str) or not ROW_ID_RE.fullmatch(item_id)):
            raise GuideError(f"{file}: {where}.id: must match {ROW_ID_RE.pattern}")
        menu.append({"label": label, "hot": hot, "id": item_id})
    if sum(1 for m in menu if m["hot"]) > 1:
        raise GuideError(f"{file}: {path}.menu: at most one hot item")
    with_menu = bool(menu)
    rows = []
    for index, row in enumerate(check_list(f["rows"], file=file, path=f"{path}.rows", low=1, high=MAX_ROWS)):
        rows.append(_check_row(row, file=file, path=f"{path}.rows[{index}]", with_menu=with_menu))
    ids = [r["id"] for r in rows if r["id"]] + [m["id"] for m in menu if m["id"]]
    if len(set(ids)) != len(ids):
        raise GuideError(f"{file}: {path}: row and menu ids must be unique")
    callouts = []
    for index, callout in enumerate(check_list(f["callouts"], file=file, path=f"{path}.callouts", low=0,
                                               high=9)):
        where = f"{path}.callouts[{index}]"
        c = check_keys(callout, file=file, path=where, allowed={"n", "at"}, required={"n", "at"})
        n = check_int(c["n"], file=file, path=f"{where}.n", low=1, high=9)
        if c["at"] not in ids:
            raise GuideError(f"{file}: {where}.at: {c['at']!r} names no row or menu item of this frame")
        callouts.append({"n": n, "at": c["at"]})
    numbers = sorted(c["n"] for c in callouts)
    if numbers != list(range(1, len(callouts) + 1)):
        raise GuideError(f"{file}: {path}.callouts: numbers must run 1 upward without gaps, found {numbers}")
    if len({c["at"] for c in callouts}) != len(callouts):
        raise GuideError(f"{file}: {path}.callouts: one callout per row or menu item")
    frame = {"id": fid, "title": title, "alt": alt, "path": crumbs, "heading": heading, "menu": menu,
             "rows": rows, "callouts": callouts}
    layout_frame(frame, where=f"{file}: {path}")  # refuses a frame that does not fit
    return frame


def _check_row(value: Any, *, file: str, path: str, with_menu: bool) -> dict:
    if not isinstance(value, dict) or value.get("kind") not in ROW_KEYS:
        raise GuideError(f"{file}: {path}.kind: must be one of {sorted(ROW_KEYS)}")
    kind = value["kind"]
    allowed, required = ROW_KEYS[kind]
    r = check_keys(value, file=file, path=path, allowed=allowed, required=required)
    row_id = r.get("id")
    if row_id is not None and (not isinstance(row_id, str) or not ROW_ID_RE.fullmatch(row_id)):
        raise GuideError(f"{file}: {path}.id: must match {ROW_ID_RE.pattern}")
    out: dict[str, Any] = {"kind": kind, "id": row_id}
    if kind in ("field", "select"):
        out["label"] = check_plain(r["label"], file=file, path=f"{path}.label", low=1, high=60, prose=False,
                                   spelling=False)
        out["value"] = check_frame_value(r["value"], file=file, path=f"{path}.value", limit=VALUE_MAX)
    elif kind == "toggle":
        out["label"] = check_plain(r["label"], file=file, path=f"{path}.label", low=1, high=60, prose=False,
                                   spelling=False)
        out["on"] = check_bool(r["on"], file=file, path=f"{path}.on")
    elif kind == "code":
        columns = CODE_ROW_COLUMNS_MENU if with_menu else CODE_ROW_COLUMNS
        text = check_code_text(r["text"], file=file, path=f"{path}.text", max_chars=CODE_ROW_MAX_LINES * (columns + 1),
                               max_lines=CODE_ROW_MAX_LINES, max_columns=columns)
        out["lines"] = text.split("\n")
    elif kind == "note":
        text = check_plain(r["text"], file=file, path=f"{path}.text", low=1, high=NOTE_WRAP * NOTE_MAX_LINES,
                           prose=False, spelling=False)
        lines = wrap_words(text, NOTE_WRAP_MENU if with_menu else NOTE_WRAP)
        if lines is None or len(lines) > NOTE_MAX_LINES:
            raise GuideError(f"{file}: {path}.text: wraps to more than {NOTE_MAX_LINES} lines")
        out["lines"] = lines
    else:
        out["label"] = check_plain(r["label"], file=file, path=f"{path}.label", low=1, high=BUTTON_LABEL_MAX,
                                   prose=False, spelling=False)
        out["primary"] = check_bool(r.get("primary", False), file=file, path=f"{path}.primary")
        align = r.get("align", "left")
        if align not in ("left", "right"):
            raise GuideError(f"{file}: {path}.align: must be left or right")
        out["align"] = align
    return out


def layout_frame(frame: dict, *, where: str = "frame") -> dict:
    """Place every element on integer coordinates and refuse a frame that would not fit:
    a row past its estimate, a frame taller than ``MAX_HEIGHT``, callouts that overlap or
    leave the frame. Returns the layout the SVG writer draws."""
    with_menu = bool(frame["menu"])
    left = CONTENT_START_MENU if with_menu else CONTENT_START
    width = CONTENT_END - left
    crumbs = " / ".join(frame["path"])
    if 72 + estimate(crumbs, "small") > CONTENT_END:
        raise GuideError(f"{where}: the path is wider than the top bar")
    anchors: dict[str, tuple[int, int, int]] = {}  # id -> (cx, cy, leader start x)
    menu_items = []
    for index, item in enumerate(frame["menu"]):
        top = TOP_BAR + MENU_TOP_PAD + MENU_ITEM_HEIGHT * index
        style = "body_bold" if item["hot"] else "body"
        edge = 16 + estimate(item["label"], style)
        if edge > MENU_CALLOUT_X - RADIUS - 4:
            raise GuideError(f"{where}: menu item {item['label']!r} is wider than the menu")
        menu_items.append({**item, "top": top})
        if item["id"]:
            anchors[item["id"]] = (MENU_CALLOUT_X, top + MENU_ITEM_HEIGHT // 2, edge + 4)
    menu_bottom = TOP_BAR + MENU_TOP_PAD + MENU_ITEM_HEIGHT * len(frame["menu"]) + MENU_TOP_PAD if with_menu else 0
    y = FIRST_ROW_Y
    heading = None
    if frame["heading"]:
        if estimate(frame["heading"], "heading") > width:
            raise GuideError(f"{where}: the heading is wider than the content")
        heading = {"text": frame["heading"], "y": y}
        y += HEADING_HEIGHT
    placed = []
    for index, row in enumerate(frame["rows"]):
        kind = row["kind"]
        if index:
            y += ROW_GAP
        item = dict(row, y=y)
        if kind in ("field", "select"):
            height = ROW_HEIGHTS[kind]
            if estimate(row["label"], "small") > width:
                raise GuideError(f"{where}: row {index + 1}'s label is wider than the content")
            if estimate(row["value"], "body") + BOX_PADDING + (20 if kind == "select" else 0) > width:
                raise GuideError(f"{where}: row {index + 1}'s value is wider than its box")
            cy, start = y + 32, CONTENT_END
        elif kind == "toggle":
            height = ROW_HEIGHTS[kind]
            edge = left + TOGGLE_LEAD + estimate(row["label"], "body")
            if edge > CONTENT_END:
                raise GuideError(f"{where}: row {index + 1}'s label is wider than the content")
            item["edge"] = edge
            cy, start = y + 15, edge + 4
            cx = min(edge + CALLOUT_GAP + RADIUS, GUTTER_X)
        elif kind == "code":
            height = 14 + 18 * len(row["lines"])
            if any(estimate(line, "mono") + BOX_PADDING > width for line in row["lines"]):
                raise GuideError(f"{where}: row {index + 1}'s code is wider than its box")
            cy, start = y + height // 2, CONTENT_END
        elif kind == "note":
            height = 24 * len(row["lines"])
            if any(estimate(line, "small") > width for line in row["lines"]):
                raise GuideError(f"{where}: row {index + 1}'s note is wider than the content")
            cy, start = y + height // 2, CONTENT_END
        else:
            height = ROW_HEIGHTS["button"]
            button_width = estimate(row["label"], "body_bold" if row["primary"] else "body") + BUTTON_PADDING
            if button_width > width:
                raise GuideError(f"{where}: row {index + 1}'s button is wider than the content")
            x = CONTENT_END - button_width if row["align"] == "right" else left
            item.update(x=x, w=button_width)
            cy = y + 22
            if row["align"] == "right":
                start = CONTENT_END
            else:
                start = x + button_width + 4
                cx = min(x + button_width + CALLOUT_GAP + RADIUS, GUTTER_X)
        item["h"] = height
        if row["id"]:
            if kind == "toggle" or (kind == "button" and row["align"] == "left"):
                anchors[row["id"]] = (cx, cy, start)
            else:
                anchors[row["id"]] = (GUTTER_X, cy, start)
        placed.append(item)
        y += height
    height = max(y, menu_bottom) + BOTTOM_PAD
    height = max(MIN_HEIGHT, ((height + 7) // 8) * 8)
    if height > MAX_HEIGHT:
        raise GuideError(f"{where}: {height} pixels tall, at most {MAX_HEIGHT}")
    if estimate(MARK, "small") > CONTENT_END - left:
        raise GuideError(f"{where}: the drawing mark does not fit")  # pragma: no cover
    circles = []
    for callout in sorted(frame["callouts"], key=lambda c: c["n"]):
        cx, cy, start = anchors[callout["at"]]
        if cx - RADIUS < 0 or cx + RADIUS > WIDTH or cy - RADIUS < TOP_BAR or cy + RADIUS > height:
            raise GuideError(f"{where}: callout {callout['n']} leaves the frame")
        for other in circles:
            if (other["cx"] - cx) ** 2 + (other["cy"] - cy) ** 2 < (2 * RADIUS) ** 2:
                raise GuideError(f"{where}: callouts {other['n']} and {callout['n']} overlap")
        circles.append({"n": callout["n"], "cx": cx, "cy": cy, "start": start})
    return {"height": height, "left": left, "width": width, "crumbs": crumbs, "menu": menu_items,
            "heading": heading, "rows": placed, "circles": circles}


# --------------------------------------------------------------------------- #
# SVG.
# --------------------------------------------------------------------------- #
def _esc(text: str) -> str:
    return html.escape(text, quote=True)


def _text(x: int, y: int, text: str, *, fill: str, size: int = 13, bold: bool = False,
          anchor: str | None = None, mono: bool = False) -> str:
    attrs = [f'x="{x}"', f'y="{y}"', f'font-size="{size}"', f'fill="{fill}"']
    if bold:
        attrs.append('font-weight="700"')
    if anchor:
        attrs.append(f'text-anchor="{anchor}"')
    if mono:
        attrs.append(f"font-family='{MONO}'")
        attrs.append('xml:space="preserve"')
    return f"<text {' '.join(attrs)}>{_esc(text)}</text>"


def render_svg(frame: dict, theme: str) -> str:
    """One drawing in one theme: deterministic, integer coordinates, no active content."""
    p = PALETTE[theme]
    lay = layout_frame(frame)
    h = lay["height"]
    left, right = lay["left"], CONTENT_END
    out = [
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {WIDTH} {h}" width="{WIDTH}" height="{h}" '
        f'role="img" aria-labelledby="t d">',
        f'<title id="t">{_esc(frame["title"])}</title>',
        f'<desc id="d">{_esc(frame["alt"])}</desc>',
        f"<g font-family='{SANS}'>",
        f'<rect x="0" y="0" width="{WIDTH}" height="{h}" fill="{p["bg"]}" stroke="{p["line"]}" stroke-width="2"/>',
        f'<rect x="1" y="1" width="{WIDTH - 2}" height="{TOP_BAR - 1}" fill="{p["chrome"]}"/>',
        f'<rect x="0" y="{TOP_BAR - 1}" width="{WIDTH}" height="1" fill="{p["line"]}"/>',
    ]
    for index in range(3):
        out.append(f'<circle cx="{20 + 12 * index}" cy="18" r="4" fill="{p["line"]}"/>')
    out.append(_text(72, 22, lay["crumbs"], fill=p["muted"], size=12))
    if lay["menu"]:
        out.append(f'<rect x="1" y="{TOP_BAR}" width="{MENU_WIDTH - 1}" height="{h - TOP_BAR - 1}" fill="{p["chrome"]}"/>')
        out.append(f'<rect x="{MENU_WIDTH - 1}" y="{TOP_BAR}" width="1" height="{h - TOP_BAR - 1}" fill="{p["line"]}"/>')
        for item in lay["menu"]:
            top = item["top"]
            if item["hot"]:
                out.append(f'<rect x="8" y="{top + 2}" width="200" height="26" rx="4" fill="{p["hi"]}"/>')
                out.append(f'<rect x="8" y="{top + 2}" width="3" height="26" fill="{p["accent"]}"/>')
            out.append(_text(16, top + 20, item["label"], fill=p["text"], bold=item["hot"]))
    if lay["heading"]:
        out.append(_text(left, lay["heading"]["y"] + 20, lay["heading"]["text"], fill=p["text"], size=16, bold=True))
    for row in lay["rows"]:
        y, kind = row["y"], row["kind"]
        if kind in ("field", "select"):
            out.append(_text(left, y + 12, row["label"], fill=p["muted"], size=12))
            out.append(f'<rect x="{left}" y="{y + 18}" width="{right - left}" height="28" rx="4" '
                       f'fill="{p["bg"]}" stroke="{p["line"]}" stroke-width="1"/>')
            out.append(_text(left + 8, y + 37, row["value"], fill=p["text"]))
            if kind == "select":
                out.append(f'<path d="M{right - 22} {y + 29} l5 5 l5 -5" fill="none" stroke="{p["muted"]}" stroke-width="2"/>')
        elif kind == "toggle":
            on = row["on"]
            out.append(f'<rect x="{left}" y="{y + 5}" width="36" height="20" rx="10" fill="{p["accent"] if on else p["line"]}"/>')
            out.append(f'<circle cx="{left + (26 if on else 10)}" cy="{y + 15}" r="7" fill="{p["accentfg"] if on else p["bg"]}"/>')
            out.append(_text(left + TOGGLE_LEAD, y + 20, row["label"], fill=p["text"]))
        elif kind == "code":
            out.append(f'<rect x="{left}" y="{y}" width="{right - left}" height="{row["h"]}" rx="4" fill="{p["code"]}"/>')
            for index, line in enumerate(row["lines"]):
                out.append(_text(left + 8, y + 20 + 18 * index, line, fill=p["text"], size=12, mono=True))
        elif kind == "note":
            for index, line in enumerate(row["lines"]):
                out.append(_text(left, y + 16 + 24 * index, line, fill=p["muted"], size=12))
        else:
            x, w = row["x"], row["w"]
            if row["primary"]:
                out.append(f'<rect x="{x}" y="{y + 6}" width="{w}" height="32" rx="6" fill="{p["accent"]}"/>')
                out.append(_text(x + 16, y + 27, row["label"], fill=p["accentfg"], bold=True))
            else:
                out.append(f'<rect x="{x}" y="{y + 6}" width="{w}" height="32" rx="6" fill="{p["bg"]}" '
                           f'stroke="{p["line"]}" stroke-width="1"/>')
                out.append(_text(x + 16, y + 27, row["label"], fill=p["text"]))
    for circle in lay["circles"]:
        cx, cy = circle["cx"], circle["cy"]
        leader = cx - RADIUS - circle["start"]
        if leader > 0:
            out.append(f'<rect x="{circle["start"]}" y="{cy - 1}" width="{leader}" height="2" fill="{p["call"]}"/>')
        out.append(f'<circle cx="{cx}" cy="{cy}" r="{RADIUS}" fill="{p["call"]}"/>')
        out.append(_text(cx, cy + 4, str(circle["n"]), fill=p["callfg"], size=12, bold=True, anchor="middle"))
    out.append(_text(right, h - 12, MARK, fill=p["muted"], size=12, anchor="end"))
    out.append("</g>")
    out.append("</svg>")
    return "\n".join(out) + "\n"


_ATTRIBUTE_RE = re.compile(r"""\s([\w:-]+)=("[^"]*"|'[^']*')""")


def svg_problems(svg: str) -> list[str]:
    """Active content or an external reference in a drawing (checked on the bytes)."""
    problems = []
    lowered = svg.lower()
    for token in ("<script", "<foreignobject", "<image", "href", "xlink", "url(", "@import", "<style",
                  "javascript:", "data:"):
        if token in lowered:
            problems.append(f"contains {token}")
    for name, value in _ATTRIBUTE_RE.findall(svg):
        if name == "xmlns":
            if value.strip("\"'") != "http://www.w3.org/2000/svg":
                problems.append("an unexpected namespace")
        elif "://" in value or name.lower().startswith("on"):
            problems.append(f"the attribute {name} names an address or an event")
    return problems


# --------------------------------------------------------------------------- #
# Contrast (WCAG 2 relative luminance).
# --------------------------------------------------------------------------- #
def _luminance(hex_colour: str) -> float:
    value = hex_colour.lstrip("#")
    channels = []
    for index in (0, 2, 4):
        c = int(value[index:index + 2], 16) / 255
        channels.append(c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4)
    r, g, b = channels
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def contrast(a: str, b: str) -> float:
    la, lb = _luminance(a), _luminance(b)
    hi, lo = max(la, lb), min(la, lb)
    return (hi + 0.05) / (lo + 0.05)


def palette_problems(palette: dict | None = None) -> list[str]:
    problems = []
    for theme, colours in (palette or PALETTE).items():
        for fg, bg, bar in CONTRAST_BARS:
            ratio = contrast(colours[fg], colours[bg])
            if ratio < bar:
                problems.append(f"{theme} {fg} on {bg} is {ratio:.2f}:1, below {bar}:1")
    return problems


# --------------------------------------------------------------------------- #
# Outputs.
# --------------------------------------------------------------------------- #
def help_path(guide: dict) -> str:
    return f"{guide['page']}/keys/#{guide['id']}"


def _day(date: _dt.date) -> str:
    return f"{date.day} {MONTHS[date.month - 1]} {date.year}"


def frame_image_paths(guide: dict, frame_id: str) -> dict[str, str]:
    return {theme: f"{ASSET_DIR.as_posix()}/{guide['id']}/{frame_id}-{theme}.svg" for theme in ("light", "dark")}


def render(guides: list[dict]) -> dict[str, str | bytes]:
    """Every output, path (relative to the root) to text, for the ready guides."""
    problems = palette_problems()
    if problems:
        raise GuideError("palette: " + "; ".join(problems))
    ready = [g for g in guides if g["status"] == "ready"]
    outputs: dict[str, str] = {}
    sizes: dict[str, int] = {}
    for guide in ready:
        total = 0
        for frame in guide["frames"]:
            for theme, path in frame_image_paths(guide, frame["id"]).items():
                svg = render_svg(frame, theme)
                size = len(svg.encode("utf-8"))
                if size > SVG_MAX_BYTES:
                    raise GuideError(f"{path}: {size:,} bytes, at most {SVG_MAX_BYTES:,}")
                problems = svg_problems(svg)
                if problems:
                    raise GuideError(f"{path}: {'; '.join(problems)}")
                outputs[path] = svg
                total += size
        for step in guide["steps"]:
            figure = step["figure"]
            if figure and figure.get("console"):
                total += sum(image["bytes"] for image in figure["images"].values())
        if total > GUIDE_IMAGES_MAX_BYTES:
            raise GuideError(f"{guide['_file']}: its images are {total:,} bytes, at most {GUIDE_IMAGES_MAX_BYTES:,}")
        sizes[guide["id"]] = total
    if sum(sizes.values()) > ALL_IMAGES_MAX_BYTES:
        raise GuideError(f"guide images are {sum(sizes.values()):,} bytes, at most {ALL_IMAGES_MAX_BYTES:,}")
    by_id = {g["id"]: g for g in ready}
    for page, target in PAGE_OUTPUTS.items():
        outputs[target.as_posix()] = render_page(page, [g for g in ready if g["page"] == page], by_id)
    outputs[GUIDES_JSON.as_posix()] = _json({"schema": SCHEMA, "generator": GENERATOR,
                                             "guides": [_guide_json(g, by_id) for g in ready]})
    outputs[INDEX_JSON.as_posix()] = _json({
        "schema": INDEX_SCHEMA, "generator": GENERATOR,
        "guides": {g["id"]: {"title": g["title"], "help": help_path(g)} for g in ready},
        "targets": [target for g in ready for target in _index_targets(g)],
    })
    return outputs


def _json(value: Any) -> str:
    return json.dumps(value, indent=2, ensure_ascii=False) + "\n"


def _figure_json(guide: dict, step: dict) -> dict | None:
    figure = step["figure"]
    if not figure:
        return None
    if figure.get("frame"):
        frame = next(f for f in guide["frames"] if f["id"] == figure["frame"])
        height = layout_frame(frame)["height"]
        paths = frame_image_paths(guide, frame["id"])
        return {
            "kind": "schematic", "title": frame["title"], "alt": frame["alt"],
            **{theme: {"src": paths[theme][len("docs/"):], "width": WIDTH, "height": height}
               for theme in ("light", "dark")},
        }
    return {
        "kind": "console", "title": figure["title"], "alt": figure["alt"],
        **{theme: {k: figure["images"][theme][k] for k in ("src", "width", "height")}
           for theme in ("light", "dark")},
    }


def _guide_json(guide: dict, by_id: dict) -> dict:
    return {
        "id": guide["id"],
        "title": guide["title"],
        "verified_on": guide["verified_on"].isoformat(),
        "verified_against": guide["verified_against"],
        "warnings": list(guide["warnings"]),
        "steps": [
            {"text": step["text"],
             "code": ({"language": step["code"]["language"], "body": step["code"]["body"],
                       "patterns": step["code"]["patterns"]} if step["code"] else None),
             "figure": _figure_json(guide, step)}
            for step in guide["steps"]
        ],
        "links": [dict(link) for link in guide["links"]],
        "help": help_path(guide),
        "see": [{"id": ref, "title": by_id[ref]["title"], "help": help_path(by_id[ref])} for ref in guide["see"]],
    }


def _index_targets(guide: dict) -> list[list]:
    """The guide's targets as ``[surface, id, field, guide id]`` rows, in its order."""
    return [[t["surface"], t["id"], t["field"], guide["id"]] for t in guide["applies_to"]]


def _see_link(page: str, other: dict) -> str:
    if other["page"] == page:
        return f"#{other['id']}"
    return f"../{other['page']}/keys.md#{other['id']}"


def render_page(page: str, guides: list[dict], by_id: dict) -> str:
    text = PAGE_TEXT[page]
    intro = (f"Each guide shows where to create or find {text['what']}, and where it goes in Agentic SOC. "
             "The numbered steps are complete on their own. The drawings show where things are on the "
             "vendor's screen; they are not screenshots.")
    if any(step["figure"] and step["figure"].get("console") for g in guides for step in g["steps"]):
        intro += " Where a guide ends in this Console, its last picture shows it."
    intro += " Vendor screens change, so each guide says when it was last checked."
    sso = any(t["surface"] == "sso" for g in guides for t in g["applies_to"])
    description = text["description_sso"] if sso and "description_sso" in text else text["description"]
    lines = [
        "---",
        f"title: {text['title']}",
        f"description: {description}",
        "---",
        "",
        GENERATED_COMMENT,
        "",
        f"# {text['title']}",
        "",
        intro,
    ]
    for guide in guides:
        lines += ["", f"## {guide['title']} {{#{guide['id']}}}", "",
                  f"*Checked on {_day(guide['verified_on'])} against {guide['verified_against']}.*"]
        if guide["warnings"]:
            lines += ["", "!!! warning"]
            for index, warning in enumerate(guide["warnings"]):
                if index:
                    lines.append("")
                lines.append(f"    {warning}")
        lines.append("")
        for number, step in enumerate(guide["steps"], 1):
            if number > 1:
                lines.append("")
            lines.append(f"{number}. {step['text']}")
            if step["code"]:
                lines += ["", f"    ```{step['code']['language']}"]
                lines += [f"    {line}" if line else "" for line in step["code"]["body"].split("\n")]
                lines.append("    ```")
            figure = _figure_json(guide, step)
            if figure:
                lines += ["",
                          f"    ![{figure['alt']}](../{figure['light']['src']}#only-light)",
                          f"    ![{figure['alt']}](../{figure['dark']['src']}#only-dark)"]
        if guide["see"]:
            links = ", ".join(f"[{by_id[ref]['title']}]({_see_link(page, by_id[ref])})" for ref in guide["see"])
            lines += ["", f"**See also:** {links}"]
        if guide["links"]:
            links = ", ".join(f"[{link['label']}]({link['href']}) ({link['publisher']})" for link in guide["links"])
            lines += ["", f"**Official documentation:** {links}"]
    lines.append("")
    return "\n".join(lines)


def stale_files(root: Path, outputs: dict) -> tuple[list[str], list[str]]:
    """Drawings under ``docs/assets/guides/`` no ready guide writes, and console pictures
    no ready guide uses."""
    asset_root = root / ASSET_DIR
    stale_svgs, unused_webps = [], []
    if not asset_root.is_dir():
        return stale_svgs, unused_webps
    for path in sorted(asset_root.rglob("*")):
        if not path.is_file():
            continue
        rel = path.relative_to(root).as_posix()
        inside_console = rel.startswith(CONSOLE_DIR.as_posix() + "/")
        if path.suffix == ".svg" and not inside_console and rel not in outputs:
            stale_svgs.append(rel)
        elif path.suffix == ".webp" and inside_console and rel not in outputs.get("_console_used", ()):
            unused_webps.append(rel)
    return stale_svgs, unused_webps


def _console_used(guides: list[dict]) -> set[str]:
    used = set()
    for guide in guides:
        if guide["status"] != "ready":
            continue
        for step in guide["steps"]:
            figure = step["figure"]
            if figure and figure.get("console"):
                used.update(f"docs/{image['src']}" for image in figure["images"].values())
    return used


def age_warnings(guides: list[dict], today: _dt.date) -> list[tuple[str, str]]:
    """``(guide file, message)`` for each ready guide checked more than ``AGE_DAYS`` ago."""
    out = []
    for guide in guides:
        if guide["status"] != "ready":
            continue
        days = (today - guide["verified_on"]).days
        if days > AGE_DAYS:
            out.append((guide["_file"], (
                f"{guide['id']} was checked {days} days ago. Check it again before the next release. "
                f"Walk its steps at the vendor, update verified_on in {guide['_file']}, run "
                f"python {GENERATOR} and, where the network allows, python scripts/check_guide_links.py.")))
    return out


def _print_age_warnings(warnings: list[tuple[str, str]]) -> None:
    """Each age warning on standard error and, in GitHub Actions, as a warning annotation on
    the guide's file (a workflow command on standard output), so it shows on the run."""
    annotate = os.environ.get("GITHUB_ACTIONS") == "true"
    for file, message in warnings:
        print(f"build_key_guides: {message}", file=sys.stderr)
        if annotate:
            print(f"::warning file={file},title=Key guide check is due::{message}")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=(__doc__ or "").split("\n", 1)[0])
    parser.add_argument("--check", action="store_true", help="validate, render in memory and compare")
    parser.add_argument("--today", type=_dt.date.fromisoformat, default=None,
                        help="the date the age rules use (YYYY-MM-DD; default today in UTC)")
    parser.add_argument("--root", type=Path, default=ROOT, help="another tree (tests)")
    args = parser.parse_args(argv)
    root = args.root.resolve()
    today = args.today or _dt.datetime.now(_dt.timezone.utc).date()
    try:
        guides = load_guides(root, today=today)
        outputs = render(guides)
    except SetupError as exc:
        print(f"build_key_guides: {exc}", file=sys.stderr)
        return 2
    except GuideError as exc:
        print(f"build_key_guides: {exc}", file=sys.stderr)
        return 1
    _print_age_warnings(age_warnings(guides, today))
    used = _console_used(guides)
    stale, unused = stale_files(root, {**outputs, "_console_used": used})
    ready = sum(1 for g in guides if g["status"] == "ready")
    drawings = sum(1 for path in outputs if path.endswith(".svg"))
    if args.check:
        problems = []
        for rel, text in sorted(outputs.items()):
            path = root / rel
            current = path.read_text(encoding="utf-8") if path.is_file() else None
            if current is None:
                problems.append(f"{rel} is missing")
            elif current != text:
                problems.append(f"{rel} is stale")
        problems += [f"{rel} is a stale drawing no ready guide writes" for rel in stale]
        problems += [f"{rel} is a console picture no ready guide uses" for rel in unused]
        if problems:
            for problem in problems:
                print(f"build_key_guides: {problem} (run {GENERATOR})", file=sys.stderr)
            return 1
        print(f"Key guides are current: {ready} ready guide(s), {len(guides) - ready} held, "
              f"{drawings} drawing file(s)")
        return 0
    for rel, text in outputs.items():
        path = root / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8", newline="\n")
    for rel in stale:
        (root / rel).unlink()
        print(f"build_key_guides: removed {rel} (no ready guide writes it)", file=sys.stderr)
    if unused:
        for rel in unused:
            print(f"build_key_guides: {rel} is a console picture no ready guide uses", file=sys.stderr)
        return 1
    print(f"Wrote the key guides: {ready} ready guide(s), {len(guides) - ready} held, {drawings} drawing file(s)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
