#!/usr/bin/env python3
"""Retake every documentation screenshot in one pass (REL-D3).

The pipeline runs ``capture.mjs`` (Playwright) over ``manifest.json`` in two scenes:

* ``fresh``: an empty install with sign-in on, a read-only Elasticsearch stand-in over
  TLS (``es_stub.py``) shown at a Compose-like address through ``hosts_shim``, the
  backend under uvicorn ``--loop asyncio`` from an empty working folder, and the Console
  under Vite;
* ``demo``: the seeded Demo started by ``scripts/run-demo.sh``.

For each target it checks what the capture shows (the privacy scan of REL-D29, the fit
of every numbered callout, REL-D31, and the text size of a featured crop, REL-D32),
encodes WebP inside the release-notes limits (REL-D6), checks the size and the theme's
luminance, and replaces the output file atomically. The run report lists every target
with its facts, sizes and result. See ``docs/development/screenshots.md``.

Usage (from the repository root)::

    backend/.venv/bin/python scripts/screenshots/take.py [--scene fresh|demo|all]
        [--only ID[,ID...]] [--list] [--check-only] [--report PATH]

Exit 0 when every requested target was written, 1 when any failed, 2 for a setup error.
Standard library only.
"""

from __future__ import annotations

import argparse
import base64
import getpass
import json
import os
import re
import secrets
import shutil
import signal
import socket
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable, Iterable

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
MANIFEST = HERE / "manifest.json"
STEPS = HERE / "steps.json"
CAPTURE = HERE / "capture.mjs"

SCHEMA = 1
SCENES = ("fresh", "demo")
ID_RE = re.compile(r"^[a-z0-9][a-z0-9-]{0,63}$")
#: The screenshot folders. ``docs/assets/guides/console/`` holds the key guides' Console crops
#: (Round 21 KGD SPEC 12), which ``scripts/build_key_guides.py`` reads and the generated key
#: pages show; ``docs/assets/releases/0.2.2/`` holds the 0.2.2 What's new figures.
OUT_PREFIXES = (
    "docs/assets/screenshots/",
    "docs/assets/releases/0.2.1/",
    "docs/assets/releases/0.2.2/",
    "docs/assets/guides/console/",
)
VIEWPORTS = {"desktop": (1440, 900), "phone": (390, 844)}
SCALE = 2
MIN_HEIGHT, MAX_HEIGHT = 900, 1600
#: A desktop target may declare a narrower width (a featured crop of a column that is wider
#: than the crop box at 1440 CSS pixels, REL-D32); 1440 is the default.
MIN_WIDTH, MAX_WIDTH = 1024, 1440
MAX_BYTES = 250_000
MAX_WIDTH_PX = 2880
QUALITY_LADDER = (86, 80, 74, 68, 62)
#: A featured notes figure: the What's new dialog shows it 592 CSS pixels wide, and the
#: Console's 14 pixel body text must render at 11 pixels or more (REL-D32).
DIALOG_FIGURE_PX = 592
BODY_TEXT_PX = 14
MIN_RENDERED_TEXT_PX = 11
FEATURED_MAX_CSS = (752, 470)
#: Shown name, shown address and port of the stand-in (REL-D4).
SHOWN_HOST, SHOWN_ADDRESS, SHOWN_PORT = "elasticsearch", "172.18.0.4", 9200
LOOPBACK = ("127.0.0.1", "localhost", "::1")
#: Account names too common to scan as a bare word (``root`` is in "Square-root scale",
#: ``user`` in "'user.name' is set"): such a user name, and any under five characters, is
#: matched only where a path or an account shows it (``/root``, ``root@host``); HOME, the
#: repository path and the temporary folder already cover the paths themselves (REL-D29).
COMMON_ACCOUNT_NAMES = frozenset({
    "admin", "administrator", "analyst", "app", "codespace", "debian", "dev", "developer", "docker",
    "ec2-user", "guest", "node", "operator", "owner", "pi", "root", "runner", "test", "ubuntu", "user",
    "vagrant", "vscode",
})
MIN_BARE_USER_NAME = 5
#: Characters that bound a needle by themselves: a needle that starts or ends with one needs
#: no word boundary on that side (``/root`` matches in ``/home/x/root``).
CONTEXT_CHARS = "/\\~@"
#: Environment names a child may inherit (REL-D30); everything else is dropped.
ENV_PASS = ("PATH", "HOME", "PLAYWRIGHT_BROWSERS_PATH")
ENV_FIXED = {"LANG": "C.UTF-8", "TZ": "UTC"}
READY_TIMEOUT_S = 120.0
STOP_GRACE_S = 10.0
ANNOTATION_KEYS_RE = re.compile(r"^[a-z0-9][a-z0-9-]{0,40}$")


class SetupError(RuntimeError):
    """A missing tool or a refused precondition: the run stops before any process starts."""


# --------------------------------------------------------------------------- #
# Manifest and steps (pure)
# --------------------------------------------------------------------------- #
def load_json(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8"))


def step_names(steps: dict[str, Any]) -> dict[str, dict[str, Any]]:
    return {str(s.get("name")): s for s in steps.get("steps") or [] if isinstance(s, dict)}


def validate(manifest: dict[str, Any], steps: dict[str, Any], root: Path = ROOT, *, outputs_exist: bool = True) -> list[str]:
    """Every problem with the manifest and the step table, one sentence each (empty when
    valid). ``outputs_exist`` also requires every ``out`` file on disk."""
    errors: list[str] = []
    if not isinstance(manifest, dict) or manifest.get("schema") != SCHEMA:
        return ["manifest.json must be an object with schema 1."]
    if not isinstance(steps, dict) or steps.get("schema") != SCHEMA:
        return ["steps.json must be an object with schema 1."]
    table = step_names(steps)
    for name, step in table.items():
        if not all(isinstance(k, str) and ANNOTATION_KEYS_RE.match(k) for k in step.get("keys") or []):
            errors.append(f"Step {name} declares a malformed key.")
        if step.get("scene") not in SCENES:
            errors.append(f"Step {name} names no known scene.")
        after = step.get("after")
        if after is not None:
            if after not in table:
                errors.append(f"Step {name} follows {after}, which steps.json does not list.")
            elif table[after].get("scene") != step.get("scene"):
                errors.append(f"Step {name} follows {after} from another scene.")
    seen_ids: set[str] = set()
    seen_out: set[str] = set()
    targets = manifest.get("targets") or []
    by_id = {str(t.get("id")): t for t in targets if isinstance(t, dict)}
    for target in targets:
        if not isinstance(target, dict):
            errors.append("Every target must be an object.")
            continue
        tid = str(target.get("id") or "")
        if not ID_RE.match(tid):
            errors.append(f"Target id {tid!r} is not a valid id.")
        if tid in seen_ids:
            errors.append(f"Target id {tid} is listed twice.")
        seen_ids.add(tid)
        out = str(target.get("out") or "")
        if not out.endswith(".webp") or not out.startswith(OUT_PREFIXES):
            errors.append(f"Target {tid} writes {out!r}, outside the screenshot folders or not WebP.")
        if out in seen_out:
            errors.append(f"Target {tid} writes {out}, which another target writes too.")
        seen_out.add(out)
        if outputs_exist and not (root / out).is_file():
            errors.append(f"Target {tid}'s output {out} does not exist.")
        scene = target.get("scene")
        if scene not in SCENES:
            errors.append(f"Target {tid} names no known scene.")
        step = table.get(str(target.get("step")))
        if step is None:
            errors.append(f"Target {tid} uses step {target.get('step')!r}, which steps.json does not list.")
        elif step.get("scene") != scene:
            errors.append(f"Target {tid} uses a step of another scene.")
        if target.get("viewport") not in VIEWPORTS:
            errors.append(f"Target {tid} has no known viewport.")
        if target.get("theme") not in ("light", "dark"):
            errors.append(f"Target {tid} has no known theme.")
        height = target.get("height", 900)
        width = target.get("width", MAX_WIDTH)
        if target.get("viewport") == "desktop":
            if not isinstance(height, int) or not MIN_HEIGHT <= height <= MAX_HEIGHT:
                errors.append(f"Target {tid} declares a height outside {MIN_HEIGHT} to {MAX_HEIGHT}.")
            if not isinstance(width, int) or not MIN_WIDTH <= width <= MAX_WIDTH:
                errors.append(f"Target {tid} declares a width outside {MIN_WIDTH} to {MAX_WIDTH}.")
        elif "height" in target or "width" in target:
            errors.append(f"Target {tid} is a phone target and cannot declare a height or a width.")
        keys = set((step or {}).get("keys") or [])
        numbers = [int((note or {}).get("n") or 0) for note in target.get("annotate") or []]
        if numbers != list(range(1, len(numbers) + 1)):
            errors.append(f"Target {tid} numbers its callouts out of order.")
        for note in target.get("annotate") or []:
            key = str((note or {}).get("target") or "")
            if not ANNOTATION_KEYS_RE.match(key) or key not in keys:
                errors.append(f"Target {tid} annotates {key!r}, which its step does not declare in steps.json.")
        scroll = target.get("scroll")
        if scroll is not None and scroll not in keys:
            errors.append(f"Target {tid} scrolls to {scroll!r}, which its step does not declare in steps.json.")
        crop = target.get("crop")
        if crop is not None and not _crop_ok(crop):
            errors.append(f"Target {tid} has a malformed crop.")
        pair = target.get("pair")
        if pair is not None:
            other = by_id.get(str(pair))
            if other is None or other.get("pair") != tid:
                errors.append(f"Target {tid} pairs with {pair}, which does not pair back.")
            elif other.get("theme") == target.get("theme"):
                errors.append(f"Target {tid} and its pair have the same theme.")
            elif json.dumps(other.get("crop"), sort_keys=True) != json.dumps(crop, sort_keys=True):
                errors.append(f"Target {tid} and its pair crop different boxes.")
        for entry in target.get("allow") or []:
            if not isinstance(entry, dict) or not entry.get("text") or not entry.get("reason"):
                errors.append(f"Target {tid} has an allow entry without its text and reason.")
        if "canvas" in target and not (isinstance(target["canvas"], str) and target["canvas"].strip()):
            errors.append(f"Target {tid} has a canvas field without its reason.")
        if not target.get("used_by"):
            errors.append(f"Target {tid} names no file that uses it.")
    return errors


def _crop_ok(crop: Any) -> bool:
    if not isinstance(crop, dict):
        return False
    if "selector" in crop:
        top = crop.get("top", 16)
        if not isinstance(top, int) or not 0 <= top <= 64:
            return False
        box = crop.get("box")
        # ``fit`` (Round 21, KGD review KX-1): the selector of the column ``capture.mjs`` draws
        # at most the box's width for the shot, so a wide column wraps instead of being cut.
        if "fit" in crop and (box is None or not isinstance(crop["fit"], str) or not crop["fit"].strip()):
            return False
        if box is None:
            return isinstance(crop["selector"], str) and bool(crop["selector"])
        return (isinstance(box, list) and len(box) == 2 and all(isinstance(v, int) for v in box)
                and box[0] <= FEATURED_MAX_CSS[0] and box[1] <= FEATURED_MAX_CSS[1]
                and abs(box[0] * 10 - box[1] * 16) <= 16)
    return all(isinstance(crop.get(k), int) for k in ("x", "y", "width", "height"))


#: Where an image may be referenced from (REL acceptance 2): the two root guides, every
#: Help Center page (the generated What's new page included) and the release notes.
IMAGE_REF_RE = re.compile(r"assets/(?:screenshots|releases/0\.2\.[12]|guides/console)/[A-Za-z0-9._-]+\.webp")
MD_ALT_RE = re.compile(r"!\[([^\]]*)\]\(([^)\s#]+)")
HTML_IMG_RE = re.compile(r"<img\b[^>]*>", re.IGNORECASE)
ATTR_RE = re.compile(r'(\w[\w-]*)="([^"]*)"')


def reference_files(root: Path = ROOT) -> list[Path]:
    files = [root / "README.md", root / "INSTALL.md"]
    for path in sorted((root / "docs").rglob("*.md")):
        if "research" in path.relative_to(root / "docs").parts[:1]:
            continue
        files.append(path)
    files.extend(sorted((root / "docs" / "releases" / "notes").glob("*.json")))
    return [f for f in files if f.is_file()]


def _notes_images(path: Path) -> list[tuple[str, str, str]]:
    """``(image path, alt, caption)`` for every screenshot of one notes file."""
    data = json.loads(path.read_text(encoding="utf-8"))
    version = str(data.get("version") or path.stem)
    out: list[tuple[str, str, str]] = []
    for update in data.get("updates") or []:
        for highlight in update.get("highlights") or []:
            shot = highlight.get("screenshot") or {}
            for theme in ("light", "dark"):
                name = shot.get(theme)
                if name:
                    out.append((f"docs/assets/releases/{version}/{name}", str(shot.get("alt") or ""),
                                str(shot.get("caption") or "")))
    return out


def scan_references(root: Path = ROOT) -> dict[str, set[str]]:
    """Every in-scope image and the files that reference it (repository paths)."""
    refs: dict[str, set[str]] = {}
    for path in reference_files(root):
        rel = path.relative_to(root).as_posix()
        if path.suffix == ".json":
            for image, _alt, _caption in _notes_images(path):
                if image.startswith(OUT_PREFIXES):
                    refs.setdefault(image, set()).add(rel)
            continue
        for match in IMAGE_REF_RE.findall(path.read_text(encoding="utf-8")):
            refs.setdefault(f"docs/{match}", set()).add(rel)
    return refs


def alt_texts(root: Path = ROOT) -> dict[str, list[tuple[str, str, str]]]:
    """Every alt text and notes caption written for an in-scope image:
    ``image -> [(file, kind, text)]``, ``kind`` being ``alt`` or ``caption``."""
    found: dict[str, list[tuple[str, str, str]]] = {}
    for path in reference_files(root):
        rel = path.relative_to(root).as_posix()
        if path.suffix == ".json":
            for image, alt, caption in _notes_images(path):
                found.setdefault(image, []).append((rel, "alt", alt))
                if caption:
                    found.setdefault(image, []).append((rel, "caption", caption))
            continue
        text = path.read_text(encoding="utf-8")
        for alt, target in MD_ALT_RE.findall(text):
            match = IMAGE_REF_RE.search(target)
            if match:
                found.setdefault(f"docs/{match.group(0)}", []).append((rel, "alt", alt))
        for tag in HTML_IMG_RE.findall(text):
            attrs = dict(ATTR_RE.findall(tag))
            match = IMAGE_REF_RE.search(attrs.get("src", ""))
            if match:
                found.setdefault(f"docs/{match.group(0)}", []).append((rel, "alt", attrs.get("alt", "")))
    return found


def reference_problems(manifest: dict[str, Any], root: Path = ROOT) -> list[str]:
    """Acceptance 2: every referenced image is a target, every target is referenced by
    exactly the files in its ``used_by``, and no image in the screenshot folders is unreferenced."""
    problems: list[str] = []
    refs = scan_references(root)
    outs = {t["out"]: t for t in manifest.get("targets") or []}
    for image, files in sorted(refs.items()):
        target = outs.get(image)
        if target is None:
            problems.append(f"{image} is referenced by {', '.join(sorted(files))} but is not a manifest target.")
            continue
        declared = set(target.get("used_by") or [])
        if files != declared:
            problems.append(f"{image} is used by {sorted(files)}, but the manifest says {sorted(declared)}.")
    for out in outs:
        if out not in refs:
            problems.append(f"{out} is a manifest target that nothing references.")
    for prefix in OUT_PREFIXES:
        folder = root / prefix
        for path in sorted(folder.glob("*")) if folder.is_dir() else []:
            rel = path.relative_to(root).as_posix()
            if rel not in refs:
                problems.append(f"{rel} is in a screenshot folder but nothing references it.")
    return problems


def predecessors(steps: dict[str, Any], name: str) -> list[str]:
    """The steps a step depends on, first first (REL-D34)."""
    table = step_names(steps)
    chain: list[str] = []
    current = table.get(name, {}).get("after")
    while current:
        chain.append(current)
        current = table.get(current, {}).get("after")
    return list(reversed(chain))


def dependants(steps: dict[str, Any], name: str) -> set[str]:
    """Every step that depends on ``name``, directly or not."""
    table = step_names(steps)
    out: set[str] = set()
    changed = True
    while changed:
        changed = False
        for step_name, step in table.items():
            if step_name not in out and (step.get("after") == name or step.get("after") in out):
                out.add(step_name)
                changed = True
    return out


# --------------------------------------------------------------------------- #
# Environment and preflight
# --------------------------------------------------------------------------- #
def child_env(environ: dict[str, str], extra: dict[str, str] | None = None) -> dict[str, str]:
    """The allowlisted environment of a child process (REL-D30): ``PATH``, ``HOME``,
    ``PLAYWRIGHT_BROWSERS_PATH`` when set, ``LANG``, ``TZ`` and ``extra``. Never a
    provider key, an ``AWS_*`` value or a proxy."""
    env = {key: environ[key] for key in ENV_PASS if environ.get(key)}
    env.update(ENV_FIXED)
    env.update(extra or {})
    return env


def fresh_backend_env(environ: dict[str, str], *, jwt: str, stamp: dict[str, str], stub_port: int) -> dict[str, str]:
    """The fresh scene's backend environment: sign-in on with no seeded account, the build
    stamp, the host shim, and no cache server. The backend's default cache address names the
    Compose service ``redis``, which this scene does not run, so without ``REDIS_URL`` set
    empty Health would read a cache server that is not answering (HEALTH HX-11, the same fix
    as ``run-demo.sh``); an empty address keeps the cache in the backend's memory, which
    Health reads as "No cache server is configured"."""
    return child_env(environ, {
        "AUTH_ENABLED": "true", "AUTH_SEED_ADMIN": "false", "AUTH_JWT_SECRET": jwt,
        "AUTH_COOKIE_SECURE": "false", "SECURITY_HEADERS_ENABLED": "true", "REDIS_URL": "", **stamp,
        "AGENTIC_SOC_SHOT_HOSTS": f"{SHOWN_HOST}:{SHOWN_PORT}={SHOWN_ADDRESS}>127.0.0.1:{stub_port}",
        "PYTHONPATH": str(HERE / "hosts_shim"), "PYTHONDONTWRITEBYTECODE": "1",
    })


def docs_toolchain_ready(root: Path = ROOT) -> bool:
    python = root / ".docs-venv" / "bin" / "python"
    if not python.exists():
        return False
    probe = subprocess.run([str(python), "-c", "import mkdocs, material"], capture_output=True, check=False)
    return probe.returncode == 0


def preflight(root: Path = ROOT, scenes: Iterable[str] = SCENES) -> list[str]:
    """What is missing before any process starts, one sentence each."""
    problems: list[str] = []
    if (root / "backend" / ".env").exists():
        problems.append("backend/.env exists: move it away, the screenshots must not read real keys.")
    if not (root / "backend" / ".venv" / "bin" / "python").exists():
        problems.append("The backend virtual environment (backend/.venv) is missing.")
    if not playwright_module(root):
        problems.append("Playwright was not found (set PLAYWRIGHT_MODULE to a folder whose node_modules holds it).")
    if not (root / "webui" / "node_modules" / "vite" / "bin" / "vite.js").exists():
        problems.append("The Console's node_modules (Vite) is missing.")
    if not convert_binary():
        problems.append("ImageMagick (convert or magick) is not on PATH.")
    if "fresh" in scenes and not shutil.which("openssl"):
        problems.append("OpenSSL is not on PATH.")
    if not shutil.which("node"):
        problems.append("Node is not on PATH.")
    return problems


def convert_binary() -> str | None:
    named = os.environ.get("SHOTS_CONVERT")
    if named:
        return named if shutil.which(named) else None
    return shutil.which("convert") or shutil.which("magick")


# --------------------------------------------------------------------------- #
# Checks (pure)
# --------------------------------------------------------------------------- #
def _bounded(needle: str) -> re.Pattern[str]:
    """``needle`` as a whole token: no letter, digit or underscore on either side, so a
    host name such as ``vm`` never matches inside a word. A side that is itself a path or
    account character (``/``, ``\\``, ``~``, ``@``) is its own boundary."""
    head = "" if needle[:1] in CONTEXT_CHARS else r"(?<![A-Za-z0-9_])"
    tail = "" if needle[-1:] in CONTEXT_CHARS else r"(?![A-Za-z0-9_])"
    return re.compile(head + re.escape(needle) + tail)


def user_name_needles(user: str) -> list[str]:
    """How the scan looks for the operating system user name: as a bare word when it is
    distinctive, else only in a path or account context (``COMMON_ACCOUNT_NAMES``)."""
    if not user:
        return []
    if len(user) >= MIN_BARE_USER_NAME and user.lower() not in COMMON_ACCOUNT_NAMES:
        return [user]
    return [f"/{user}", f"\\{user}", f"~{user}", f"{user}@", f"@{user}"]


def privacy_hits(snapshot: dict[str, Any], forbidden: Iterable[str], allow: Iterable[str] = ()) -> list[str]:
    """The forbidden strings a capture shows (REL-D29). ``snapshot`` is what the page
    showed: ``text`` (the body's text), ``inputs`` (``{type, value, revealed}`` for every
    input, textarea and select), ``attrs`` (placeholder, title, aria-label and alt
    values) and ``svg`` (SVG text). A masked password input's value is skipped unless its
    eye button revealed it. An occurrence is accepted only through ``allow``."""
    parts: list[str] = [str(snapshot.get("text") or "")]
    for item in snapshot.get("inputs") or []:
        if not isinstance(item, dict):
            continue
        if str(item.get("type") or "").lower() == "password" and not item.get("revealed"):
            continue
        parts.append(str(item.get("value") or ""))
    parts.extend(str(v) for v in snapshot.get("attrs") or [])
    parts.extend(str(v) for v in snapshot.get("svg") or [])
    shown = "\n".join(parts)
    for allowed in allow:
        if allowed:
            shown = shown.replace(str(allowed), " ")
    hits: list[str] = []
    for needle in forbidden:
        if needle and _bounded(str(needle)).search(shown) and needle not in hits:
            hits.append(str(needle))
    return hits


def canvas_problems(target: dict[str, Any], snapshot: dict[str, Any]) -> list[str]:
    """REL-D29: canvas pixels cannot be scanned, so a captured area that holds a visible
    ``canvas`` needs the target's ``canvas`` reason in the manifest."""
    count = int(snapshot.get("canvas") or 0)
    if count and not str(target.get("canvas") or "").strip():
        return [f"The captured area holds {count} canvas element(s) the privacy scan cannot read; "
                "name the canvas and its reason in the target's canvas field."]
    return []


def fit_problems(annotations: Iterable[dict[str, Any]], frame: tuple[float, float]) -> list[str]:
    """REL-D31: every numbered callout's box wholly inside the frame, its centre and its
    four corners inset by 4 pixels hit-testing to the target or inside it."""
    width, height = frame
    problems: list[str] = []
    for note in annotations:
        box = note.get("box")
        label = f"callout {note.get('n')} ({note.get('target')})"
        if not box:
            problems.append(f"{label} was not found.")
            continue
        x, y, w, h = (float(box[k]) for k in ("x", "y", "width", "height"))
        if x < 0 or y < 0 or x + w > width + 0.5 or y + h > height + 0.5:
            problems.append(f"{label} is not wholly inside the frame.")
            continue
        hits = list(note.get("hits") or [])
        if len(hits) != 5 or not all(hits):
            problems.append(f"{label} is covered by another element.")
    return problems


def rendered_text_px(crop_css_width: float, display_px: int = DIALOG_FIGURE_PX, body_px: int = BODY_TEXT_PX) -> float:
    """The body text size a crop ``crop_css_width`` CSS pixels wide renders at when shown
    ``display_px`` wide."""
    return body_px * display_px / float(crop_css_width)


def crop_problems(target: dict[str, Any], crop_css: tuple[float, float] | None) -> list[str]:
    """REL-D32: a featured crop renders its body text at 11 pixels or more in the dialog."""
    crop = target.get("crop") or {}
    if not isinstance(crop, dict) or "box" not in crop:
        return []
    if not crop_css:
        return ["The crop's element was not found."]
    width, height = crop_css
    if rendered_text_px(width) < MIN_RENDERED_TEXT_PX:
        return [f"The crop is {int(width)} CSS pixels wide, so its text would render below {MIN_RENDERED_TEXT_PX} pixels."]
    if abs(width * 10 - height * 16) > 16:
        return ["The crop is not 16:10."]
    return []


def expected_size(target: dict[str, Any]) -> tuple[int, int] | None:
    """The pixel size a target without a crop must have (``None`` with a crop)."""
    if target.get("crop"):
        return None
    if target.get("viewport") == "phone":
        width, height = VIEWPORTS["phone"]
        return width * SCALE, height * SCALE
    return int(target.get("width", MAX_WIDTH)) * SCALE, int(target.get("height", 900)) * SCALE


def size_problems(target: dict[str, Any], size: tuple[int, int], nbytes: int) -> list[str]:
    width, height = size
    problems: list[str] = []
    if width > MAX_WIDTH_PX:
        problems.append(f"The image is {width} pixels wide, over {MAX_WIDTH_PX}.")
    expected = expected_size(target)
    if expected is not None and (width, height) != expected:
        problems.append(f"The image is {width} by {height}, expected {expected[0]} by {expected[1]}.")
    crop = target.get("crop") or {}
    if isinstance(crop, dict) and "box" in crop:
        limit = (FEATURED_MAX_CSS[0] * SCALE, FEATURED_MAX_CSS[1] * SCALE)
        if width > limit[0] or height > limit[1] or abs(width * 10 - height * 16) > 32:
            problems.append(f"The featured crop is {width} by {height}, not 16:10 within {limit[0]} by {limit[1]}.")
    if nbytes > MAX_BYTES:
        problems.append(f"The image is {nbytes:,} bytes, over {MAX_BYTES:,}.")
    return problems


def parse_luminance(text: str) -> float:
    """ImageMagick's ``%[fx:mean]`` answer (0 to 1)."""
    value = float(str(text).strip().splitlines()[-1])
    if not 0.0 <= value <= 1.0:
        raise ValueError(f"luminance {value} is outside 0 to 1")
    return value


def luminance_problems(theme: str, luminance: float) -> list[str]:
    if theme == "light" and luminance <= 0.5:
        return [f"A light capture reads mean luminance {luminance:.3f}, at or below 0.5."]
    if theme == "dark" and luminance >= 0.5:
        return [f"A dark capture reads mean luminance {luminance:.3f}, at or above 0.5."]
    return []


def quality_ladder(encode: Callable[[int], int], limit: int = MAX_BYTES, ladder: tuple[int, ...] = QUALITY_LADDER) -> tuple[int, int] | None:
    """The first quality of ``ladder`` whose encoding ``encode(q)`` (its byte count) fits
    ``limit``, with that count; ``None`` when none fits."""
    for quality in ladder:
        size = encode(quality)
        if size <= limit:
            return quality, size
    return None


def webp_size(data: bytes) -> tuple[int, int]:
    """The pixel size from a WebP header (VP8, VP8L or VP8X), without decoding."""
    if len(data) < 30 or data[:4] != b"RIFF" or data[8:12] != b"WEBP":
        raise ValueError("not a WebP file")
    chunk = data[12:16]
    if chunk == b"VP8X":
        width = 1 + int.from_bytes(data[24:27], "little")
        height = 1 + int.from_bytes(data[27:30], "little")
    elif chunk == b"VP8L":
        bits = int.from_bytes(data[21:25], "little")
        width = (bits & 0x3FFF) + 1
        height = ((bits >> 14) & 0x3FFF) + 1
    elif chunk == b"VP8 ":
        width = int.from_bytes(data[26:28], "little") & 0x3FFF
        height = int.from_bytes(data[28:30], "little") & 0x3FFF
    else:
        raise ValueError(f"unknown WebP chunk {chunk!r}")
    return width, height


def forbidden_strings(*, ports: Iterable[int], temp_dir: str, root: Path = ROOT,
                      secrets_used: Iterable[str] = ()) -> list[str]:
    """REL-D29's list: loopback names, every chosen port, the temporary folder, the
    repository path, ``HOME``, the host name and its addresses, the user name and every
    generated secret."""
    items: list[str] = list(LOOPBACK)
    items.extend(str(p) for p in ports)
    items.extend([temp_dir, str(root)])
    home = os.environ.get("HOME") or ""
    if home and home != "/":
        items.append(home)
    host = socket.gethostname()
    items.append(host)
    try:
        items.extend(socket.gethostbyname_ex(host)[2])
    except OSError:
        pass
    try:
        items.extend(user_name_needles(getpass.getuser()))
    except (KeyError, OSError):
        pass
    items.extend(secrets_used)
    out: list[str] = []
    for item in items:
        if item and item not in out:
            out.append(item)
    return out


def forbidden_kind(hit: str) -> str:
    """What a forbidden string is, in words (the report never repeats the string itself)."""
    if hit in LOOPBACK:
        return "a loopback address"
    if hit.isdigit():
        return "a port this run chose"
    if hit == socket.gethostname():
        return "the host name"
    try:
        if hit == getpass.getuser() or hit.strip(CONTEXT_CHARS) == getpass.getuser():
            return "the user name"
    except (KeyError, OSError):
        pass
    if hit == os.environ.get("HOME"):
        return "the home folder"
    if hit == str(ROOT):
        return "the repository path"
    if hit.startswith(tempfile.gettempdir()):
        return "the temporary folder"
    return "a generated secret or a resolved address"


def scrub(value: Any, forbidden: Iterable[str]) -> Any:
    """``value`` with every forbidden string replaced by ``<redacted>`` (the run report)."""
    patterns = [_bounded(str(f)) for f in forbidden if f]
    if isinstance(value, str):
        for pattern in patterns:
            value = pattern.sub("<redacted>", value)
        return value
    if isinstance(value, list):
        return [scrub(v, forbidden) for v in value]
    if isinstance(value, dict):
        return {k: scrub(v, forbidden) for k, v in value.items()}
    return value


# --------------------------------------------------------------------------- #
# Processes
# --------------------------------------------------------------------------- #
#: How long a port in a set range may take to come free: a port an earlier scene closed sits
#: in TIME_WAIT for about a minute, and ``run-demo.sh`` probes without SO_REUSEADDR.
RANGE_WAIT_S = 120.0


def _bindable(port: int) -> bool:
    """Whether ``port`` binds on loopback the strict way (no SO_REUSEADDR), as the
    ``run-demo.sh`` port check does."""
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
        try:
            probe.bind(("127.0.0.1", port))
        except OSError:
            return False
        return True


def free_port(candidates: Iterable[int] | None = None, tries: int = 20, wait_s: float = RANGE_WAIT_S) -> int:
    """A free loopback port: from ``candidates`` when given (never outside them, so a set
    range is never left; it waits up to ``wait_s`` for one to come free), else a random
    high port."""
    if candidates is None:
        for port in [secrets.randbelow(20_000) + 30_000 for _ in range(tries)]:
            if _bindable(port):
                return port
        raise SetupError("No free loopback port was found.")
    pool = list(candidates)
    deadline = time.monotonic() + wait_s
    while pool:
        for port in pool:
            if _bindable(port):
                return port
        if time.monotonic() >= deadline:
            break
        time.sleep(1.0)
    raise SetupError("No free loopback port is left in the range set for this run (SHOTS_*_PORTS).")


def port_range(name: str) -> list[int] | None:
    """``SHOTS_<name>_PORTS`` as a list (``18651-18654``), when set."""
    raw = os.environ.get(f"SHOTS_{name}_PORTS", "").strip()
    if not raw:
        return None
    low, _, high = raw.partition("-")
    return list(range(int(low), int(high or low) + 1))


@dataclass
class Started:
    name: str
    process: subprocess.Popen[bytes]
    log: Path


@dataclass
class Processes:
    """Every process group this run started, stopped on every exit path."""

    started: list[Started] = field(default_factory=list)

    def start(self, name: str, argv: list[str], *, cwd: Path, env: dict[str, str], log: Path) -> Started:
        handle = log.open("wb")
        process = subprocess.Popen(argv, cwd=str(cwd), env=env, stdout=handle, stderr=subprocess.STDOUT,
                                   start_new_session=True)
        handle.close()
        item = Started(name, process, log)
        self.started.append(item)
        return item

    def stop(self, item: Started) -> None:
        if item not in self.started:
            return
        try:
            pgid = os.getpgid(item.process.pid)
        except ProcessLookupError:
            pgid = item.process.pid
        try:
            os.killpg(pgid, signal.SIGTERM)
        except ProcessLookupError:
            pass
        deadline = time.monotonic() + STOP_GRACE_S
        while time.monotonic() < deadline and _group_alive(pgid):
            time.sleep(0.2)
        if _group_alive(pgid):
            try:
                os.killpg(pgid, signal.SIGKILL)
            except ProcessLookupError:
                pass
            time.sleep(0.5)
        try:
            item.process.wait(timeout=5)
        except subprocess.TimeoutExpired:
            pass
        if _group_alive(pgid):
            raise RuntimeError(f"{item.name} is still running after SIGKILL")
        self.started.remove(item)

    def stop_all(self) -> None:
        for item in list(reversed(self.started)):
            try:
                self.stop(item)
            except RuntimeError as exc:
                print(f"take.py: {exc}", file=sys.stderr)


def _group_alive(pgid: int) -> bool:
    try:
        os.killpg(pgid, 0)
    except ProcessLookupError:
        return False
    except PermissionError:
        return True
    return True


_NO_PROXY = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def wait_http(url: str, *, timeout: float = READY_TIMEOUT_S, context: Any = None, alive: Started | None = None) -> None:
    deadline = time.monotonic() + timeout
    last: Any = None
    while time.monotonic() < deadline:
        if alive is not None and alive.process.poll() is not None:
            raise RuntimeError(f"{alive.name} exited before it answered")
        try:
            if context is not None:
                urllib.request.urlopen(url, timeout=2, context=context)  # noqa: S310 - loopback
            else:
                _NO_PROXY.open(url, timeout=2)
            return
        except urllib.error.HTTPError as exc:
            if exc.code < 500:
                return
            last = exc
        except OSError as exc:
            last = exc
        time.sleep(0.5)
    raise RuntimeError(f"no answer from a started server within {int(timeout)} s ({type(last).__name__})")


# --------------------------------------------------------------------------- #
# Encoding
# --------------------------------------------------------------------------- #
def encode_webp(png: Path, out_tmp: Path, quality: int) -> int:
    tool = convert_binary() or "convert"
    subprocess.run([tool, str(png), "-strip", "-quality", str(quality), "-define", "webp:method=6",
                    f"webp:{out_tmp}"], check=True, capture_output=True)
    return out_tmp.stat().st_size


def mean_luminance(png: Path) -> float:
    tool = convert_binary() or "convert"
    result = subprocess.run([tool, str(png), "-colorspace", "Gray", "-format", "%[fx:mean]", "info:"],
                            check=True, capture_output=True, text=True)
    return parse_luminance(result.stdout)


def finish_target(target: dict[str, Any], record: dict[str, Any], png: Path, forbidden: list[str],
                  work: Path, root: Path = ROOT) -> dict[str, Any]:
    """Check one captured PNG and, when every check passes, replace its WebP atomically."""
    result: dict[str, Any] = {"id": target["id"], "file": target["out"], "facts": record.get("facts") or {},
                              "duration_s": record.get("duration_s"), "theme": target.get("theme"),
                              "viewport": target.get("viewport"), "callouts": len(target.get("annotate") or [])}
    if target.get("viewport") == "desktop":
        result["height"] = int(target.get("height", 900))
        if "width" in target:
            result["width"] = int(target["width"])
    allow = [str(entry.get("text")) for entry in target.get("allow") or []]
    problems: list[str] = list(record.get("problems") or [])
    hits = privacy_hits(record.get("snapshot") or {}, forbidden, allow)
    problems.extend(canvas_problems(target, record.get("snapshot") or {}))
    if hits:
        if os.environ.get("SHOTS_DEBUG"):
            # Local debugging only: where each hit sits, on stderr, never in the report.
            shown = json.dumps(record.get("snapshot") or {})
            for hit in hits:
                for match in _bounded(hit).finditer(shown):
                    print(f"take.py: {target['id']}: ...{shown[max(0, match.start() - 60):match.end() + 60]}...", file=sys.stderr)
        kinds = sorted({forbidden_kind(hit) for hit in hits})
        problems.append(f"The capture shows {', '.join(kinds)}.")
    if target.get("annotate"):
        frame = tuple(record.get("frame") or (0, 0))
        problems.extend(fit_problems(record.get("annotations") or [], frame))  # type: ignore[arg-type]
    problems.extend(crop_problems(target, tuple(record["crop_css"]) if record.get("crop_css") else None))
    if not png.is_file():
        problems.append("No PNG was captured.")
    if problems:
        result.update(status="failed", reasons=problems)
        return result
    luminance = mean_luminance(png)
    result["mean_luminance"] = round(luminance, 4)
    problems.extend(luminance_problems(str(target.get("theme")), luminance))
    tmp = work / f"{target['id']}.webp"
    fitted = quality_ladder(lambda q: encode_webp(png, tmp, q))
    if fitted is None:
        problems.append(f"The image does not fit {MAX_BYTES:,} bytes at quality {QUALITY_LADDER[-1]}.")
        result.update(status="failed", reasons=problems)
        return result
    quality, nbytes = fitted
    data = tmp.read_bytes()
    size = webp_size(data)
    result.update(quality=quality, bytes=nbytes, size=list(size))
    problems.extend(size_problems(target, size, nbytes))
    if problems:
        result.update(status="failed", reasons=problems)
        return result
    out = root / target["out"]
    if out.is_file() and out.read_bytes() == data:
        result["status"] = "unchanged"
        return result
    staged = out.with_name(f".{out.name}.tmp")
    # A new screenshot folder (the key guides' console/ folder on its first capture).
    staged.parent.mkdir(parents=True, exist_ok=True)
    staged.write_bytes(data)
    os.replace(staged, out)
    result["status"] = "written"
    return result


# --------------------------------------------------------------------------- #
# Scenes
# --------------------------------------------------------------------------- #
def make_tls(work: Path) -> dict[str, Path]:
    """A throwaway CA and a server certificate for ``elasticsearch`` (400 days each)."""
    ca_key, ca_pem = work / "ca.key", work / "ca.pem"
    key, csr, pem, ext = work / "server.key", work / "server.csr", work / "server.pem", work / "server.ext"
    run = lambda *argv: subprocess.run(argv, check=True, capture_output=True)  # noqa: E731
    run("openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", str(ca_key), "-out", str(ca_pem),
        "-days", "400", "-subj", "/CN=Example internal CA (documentation)",
        "-addext", "basicConstraints=critical,CA:TRUE", "-addext", "keyUsage=critical,keyCertSign,cRLSign")
    run("openssl", "req", "-newkey", "rsa:2048", "-nodes", "-keyout", str(key), "-out", str(csr),
        "-subj", f"/CN={SHOWN_HOST}")
    ext.write_text(f"subjectAltName=DNS:{SHOWN_HOST}\nextendedKeyUsage=serverAuth\n"
                   "basicConstraints=CA:FALSE\nkeyUsage=critical,digitalSignature,keyEncipherment\n", encoding="utf-8")
    run("openssl", "x509", "-req", "-in", str(csr), "-CA", str(ca_pem), "-CAkey", str(ca_key), "-CAcreateserial",
        "-out", str(pem), "-days", "400", "-extfile", str(ext))
    return {"ca": ca_pem, "ca_key": ca_key, "cert": pem, "key": key}


def build_stamp(root: Path = ROOT) -> dict[str, str]:
    version = (root / "VERSION").read_text(encoding="utf-8").strip()
    sha = subprocess.run(["git", "-C", str(root), "rev-parse", "HEAD"], capture_output=True, text=True).stdout.strip()
    date = subprocess.run(["git", "-C", str(root), "log", "-1", "--format=%cI"], capture_output=True, text=True).stdout.strip()
    return {"TLSOC_VERSION": version, "TLSOC_RELEASE_CHANNEL": "testing", "TLSOC_BUILD_SHA": sha or "unknown",
            "TLSOC_BUILD_DATE": date}


def playwright_module(root: Path = ROOT) -> str | None:
    """A folder whose ``node_modules`` holds ``playwright``: ``PLAYWRIGHT_MODULE``, the
    Console's ``webui``, this folder, then the global npm root's parent."""
    named = os.environ.get("PLAYWRIGHT_MODULE")
    if named:
        return named if (Path(named) / "node_modules" / "playwright").exists() else None
    for folder in (root / "webui", HERE):
        if (folder / "node_modules" / "playwright").exists():
            return str(folder)
    npm = shutil.which("npm")
    if npm:
        found = subprocess.run([npm, "root", "-g"], capture_output=True, text=True, check=False).stdout.strip()
        if found and (Path(found) / "playwright").exists():
            return str(Path(found).parent)
    return None


@dataclass
class Run:
    args: argparse.Namespace
    manifest: dict[str, Any]
    steps: dict[str, Any]
    work: Path
    procs: Processes = field(default_factory=Processes)
    results: list[dict[str, Any]] = field(default_factory=list)
    scene_facts: dict[str, Any] = field(default_factory=dict)
    #: The current scene's forbidden strings: what its captures are scanned against.
    forbidden: list[str] = field(default_factory=list)
    #: Every scene's forbidden strings so far: what the report and error messages are
    #: scrubbed of, so a later scene never lets an earlier scene's port or password through.
    seen_forbidden: list[str] = field(default_factory=list)

    def use_forbidden(self, items: Iterable[str]) -> list[str]:
        """Start a scene's forbidden list and add it to the run's union."""
        self.forbidden = list(items)
        for item in self.forbidden:
            if item not in self.seen_forbidden:
                self.seen_forbidden.append(item)
        return self.forbidden

    def targets_for(self, scene: str) -> list[dict[str, Any]]:
        wanted = set(self.args.only.split(",")) if self.args.only else None
        return [t for t in self.manifest["targets"] if t["scene"] == scene and (wanted is None or t["id"] in wanted)]

    def capture(self, scene: str, url: str, targets: list[dict[str, Any]], extra: dict[str, str]) -> dict[str, Any]:
        out_dir = self.work / f"png-{scene}"
        out_dir.mkdir(exist_ok=True)
        job = self.work / f"job-{scene}.json"
        result_path = self.work / f"result-{scene}.json"
        job.write_text(json.dumps({
            "scene": scene, "url": url, "out": str(out_dir), "result": str(result_path),
            "targets": targets, "steps": self.steps["steps"], "scale": SCALE,
            "only": bool(self.args.only), "debug_dir": os.environ.get("SHOTS_KEEP_PNG") or None, **extra,
        }), encoding="utf-8")
        env = child_env(os.environ, {"SHOTS_JOB": str(job), "PLAYWRIGHT_MODULE": playwright_module() or "",
                                     "SHOTS_PYTHON": sys.executable})
        started = self.procs.start(f"capture-{scene}", ["node", str(CAPTURE)], cwd=self.work, env=env,
                                   log=self.work / f"capture-{scene}.log")
        started.process.wait()
        self.procs.started.remove(started)
        if not result_path.is_file():
            tail = (self.work / f"capture-{scene}.log").read_text(encoding="utf-8", errors="replace")[-4000:]
            raise RuntimeError(f"capture.mjs wrote no result for the {scene} scene:\n{scrub(tail, self.seen_forbidden)}")
        return json.loads(result_path.read_text(encoding="utf-8"))

    def finish(self, scene: str, targets: list[dict[str, Any]], outcome: dict[str, Any]) -> None:
        records = outcome.get("targets") or {}
        self.scene_facts[scene] = {"steps": outcome.get("steps") or {}, "facts": outcome.get("facts") or {}}
        if outcome.get("error"):
            self.scene_facts[scene]["error"] = str(outcome["error"])[:300]
        for target in targets:
            record = records.get(target["id"])
            if record is None:
                self.results.append({"id": target["id"], "file": target["out"], "status": "failed",
                                     "reasons": ["capture.mjs did not reach this target."]})
                continue
            if record.get("skipped"):
                self.results.append({"id": target["id"], "file": target["out"], "status": "skipped",
                                     "reasons": [record.get("skipped")]})
                continue
            png = Path(record.get("png") or self.work / "missing.png")
            self.results.append(finish_target(target, record, png, self.forbidden, self.work))

    # ----- the fresh scene ---------------------------------------------------- #
    def scene_fresh(self) -> None:
        targets = self.targets_for("fresh")
        if not targets:
            return
        backend_ports = port_range("BACKEND")
        web_ports = port_range("WEB")
        tls = make_tls(self.work)
        # The stand-in is never shown and never reached from outside: its own range when
        # set, else a random high port, so a one-port backend range serves the backend.
        stub_port = free_port(port_range("STUB"))
        stub = self.procs.start(
            "es-stub",
            [sys.executable, str(HERE / "es_stub.py"), "--port", str(stub_port), "--cert", str(tls["cert"]),
             "--key", str(tls["key"]), "--index-prefix", "all-logs-"],
            cwd=self.work, env=child_env(os.environ), log=self.work / "es-stub.log",
        )
        import ssl  # noqa: PLC0415

        stub_ctx = ssl.create_default_context(cafile=str(tls["ca"]))
        stub_ctx.check_hostname = False
        wait_http(f"https://127.0.0.1:{stub_port}/_security/_authenticate", context=stub_ctx, alive=stub)
        backend_port = free_port(None if backend_ports is None else [p for p in backend_ports if p != stub_port])
        backend_cwd = self.work / "backend-cwd"
        backend_cwd.mkdir()
        stamp = build_stamp()
        jwt = secrets.token_hex(32)
        backend = self.procs.start(
            "backend",
            [sys.executable, "-m", "uvicorn", "app.main:app", "--app-dir", str(ROOT / "backend"), "--loop", "asyncio",
             "--host", "127.0.0.1", "--port", str(backend_port)],
            cwd=backend_cwd,
            env=fresh_backend_env(os.environ, jwt=jwt, stamp=stamp, stub_port=stub_port),
            log=self.work / "backend-fresh.log",
        )
        wait_http(f"http://127.0.0.1:{backend_port}/api/health/live", alive=backend)
        # The health answers the install guide quotes (D10), from this 0.2.1 backend.
        health = {}
        for name in ("live", "ready", "build-info"):
            with _NO_PROXY.open(f"http://127.0.0.1:{backend_port}/api/health/{name}", timeout=10) as answer:
                health[name] = json.loads(answer.read().decode("utf-8"))
        web_port = free_port(None if web_ports is None else [p for p in web_ports if p not in (stub_port, backend_port)])
        vite = self.procs.start(
            "vite",
            ["node", str(ROOT / "webui" / "node_modules" / "vite" / "bin" / "vite.js"), "--host", "127.0.0.1",
             "--port", str(web_port), "--strictPort"],
            cwd=ROOT / "webui",
            env=child_env(os.environ, {"BACKEND_URL": f"http://127.0.0.1:{backend_port}", **stamp}),
            log=self.work / "vite-fresh.log",
        )
        wait_http(f"http://127.0.0.1:{web_port}/", alive=vite)
        admin_password = "Doc-" + secrets.token_urlsafe(18)
        analyst_temp = "Tmp-" + secrets.token_urlsafe(18)
        analyst_password = "Doc-" + secrets.token_urlsafe(18)
        api_key = base64.b64encode(secrets.token_bytes(24)).decode("ascii")
        tls_key = tls["key"].read_text(encoding="utf-8")
        key_lines = [line for line in tls_key.splitlines() if line and not line.startswith("-----")]
        self.use_forbidden(forbidden_strings(
            ports=(stub_port, backend_port, web_port), temp_dir=str(self.work),
            secrets_used=[admin_password, analyst_temp, analyst_password, jwt, *key_lines[:3]],
        ))
        try:
            outcome = self.capture("fresh", f"http://127.0.0.1:{web_port}", targets, {
                "admin_password": admin_password, "analyst_temp": analyst_temp,
                "analyst_password": analyst_password, "api_key": api_key,
                "ca_pem": tls["ca"].read_text(encoding="utf-8"),
                "stub_control": f"https://127.0.0.1:{stub_port}", "ca_file": str(tls["ca"]),
                "forbid": self.forbidden, "totp": str(HERE / "totp.py"),
            })
            self.finish("fresh", targets, outcome)
            self.scene_facts["fresh"]["health"] = health
        finally:
            for item in (vite, backend, stub):
                self.procs.stop(item)
            for path in tls.values():
                path.unlink(missing_ok=True)

    # ----- the Demo scene ----------------------------------------------------- #
    def scene_demo(self) -> None:
        targets = self.targets_for("demo")
        if not targets:
            return
        if not docs_toolchain_ready():
            bundle = subprocess.run(["npm", "run", "docs:bundle"], cwd=str(ROOT / "webui"), capture_output=True)
            if bundle.returncode != 0:
                raise SetupError("The documentation toolchain could not be prepared (npm run docs:bundle failed).")
        backend_port = free_port(port_range("BACKEND"))
        web_ports = port_range("WEB")
        web_port = free_port(None if web_ports is None else [p for p in web_ports if p != backend_port])
        demo = self.procs.start(
            "run-demo",
            ["bash", str(ROOT / "scripts" / "run-demo.sh")],
            cwd=ROOT,
            env=child_env(os.environ, {"BACKEND_PORT": str(backend_port), "WEBUI_PORT": str(web_port),
                                       "DEMO_MODE": "seeded", "TLSOC_RELEASE_CHANNEL": "testing"}),
            log=self.work / "run-demo.log",
        )
        self.use_forbidden(forbidden_strings(ports=(backend_port, web_port), temp_dir=str(self.work)))
        try:
            wait_http(f"http://127.0.0.1:{backend_port}/api/health/live", timeout=240, alive=demo)
            wait_http(f"http://127.0.0.1:{web_port}/", timeout=240, alive=demo)
            outcome = self.capture("demo", f"http://127.0.0.1:{web_port}", targets, {
                "user": "Admin", "password": "Admin@123", "forbid": self.forbidden,
            })
            self.finish("demo", targets, outcome)
        finally:
            self.procs.stop(demo)


def report_path_allowed(path: Path, root: Path = ROOT) -> bool:
    """A run report goes outside the repository, or under ``docs/research/`` (REL-D29)."""
    resolved = path.resolve()
    try:
        relative = resolved.relative_to(root.resolve())
    except ValueError:
        return True
    return relative.parts[:2] == ("docs", "research")


def write_report(run: Run, path: str, started: float) -> None:
    report = {
        "schema": 1,
        "duration_s": round(time.time() - started, 1),
        "scenes": run.scene_facts,
        "targets": run.results,
    }
    clean = scrub(report, run.seen_forbidden + [str(run.work)])
    target = Path(path)
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(clean, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--scene", choices=("fresh", "demo", "all"), default="all")
    parser.add_argument("--only", help="comma-separated target ids")
    parser.add_argument("--list", action="store_true")
    parser.add_argument("--check-only", action="store_true")
    parser.add_argument("--report", help="where to write the run report (JSON)")
    args = parser.parse_args(argv)
    try:
        manifest, steps = load_json(MANIFEST), load_json(STEPS)
    except (OSError, ValueError) as exc:
        print(f"take.py: the manifest or the step table cannot be read ({exc}).", file=sys.stderr)
        return 2
    errors = validate(manifest, steps, outputs_exist=args.check_only)
    if args.list:
        for target in manifest.get("targets") or []:
            print(f"{target.get('id'):34} {target.get('scene'):6} {target.get('theme'):5} {target.get('out')}")
        return 0 if not errors else 2
    if errors:
        for line in errors:
            print(f"take.py: {line}", file=sys.stderr)
        return 2
    if args.report and not report_path_allowed(Path(args.report)):
        print("take.py: --report must name a path outside the repository or under docs/research/.", file=sys.stderr)
        return 2
    if args.check_only:
        problems = reference_problems(manifest)
        for line in problems:
            print(f"take.py: {line}", file=sys.stderr)
        if problems:
            return 1
        print(f"take.py: {len(manifest['targets'])} targets, {len(steps['steps'])} steps and every reference are consistent.")
        return 0
    if args.only:
        unknown = set(args.only.split(",")) - {t["id"] for t in manifest["targets"]}
        if unknown:
            print(f"take.py: unknown target(s): {', '.join(sorted(unknown))}.", file=sys.stderr)
            return 2
    scenes = SCENES if args.scene == "all" else (args.scene,)
    problems = preflight(ROOT, scenes)
    if problems:
        for line in problems:
            print(f"take.py: {line}", file=sys.stderr)
        return 2
    started = time.time()
    work = Path(tempfile.mkdtemp(prefix="agentic-soc-shots-"))
    run = Run(args=args, manifest=manifest, steps=steps, work=work)

    def interrupted(signum: int, _frame: Any) -> None:
        raise KeyboardInterrupt(signum)

    signal.signal(signal.SIGTERM, interrupted)
    code = 0
    try:
        for scene in scenes:
            try:
                getattr(run, f"scene_{scene}")()
            except SetupError as exc:
                print(f"take.py: {exc}", file=sys.stderr)
                code = 2
            except (RuntimeError, subprocess.CalledProcessError) as exc:
                print(f"take.py: the {scene} scene stopped: {scrub(str(exc), run.seen_forbidden)}", file=sys.stderr)
                code = max(code, 1)
                for target in run.targets_for(scene):
                    if not any(r["id"] == target["id"] for r in run.results):
                        run.results.append({"id": target["id"], "file": target["out"], "status": "failed",
                                            "reasons": ["The scene stopped before this target."]})
    except KeyboardInterrupt:
        code = 1
    finally:
        run.procs.stop_all()
        keep = os.environ.get("SHOTS_KEEP_PNG")
        if keep:
            Path(keep).mkdir(parents=True, exist_ok=True)
            for png in work.glob("png-*/*.png"):
                shutil.copy2(png, Path(keep) / png.name)
        if args.report:
            write_report(run, args.report, started)
        shutil.rmtree(work, ignore_errors=True)
    written = [r for r in run.results if r["status"] == "written"]
    same = [r for r in run.results if r["status"] == "unchanged"]
    failed = [r for r in run.results if r["status"] in ("failed", "skipped")]
    for result in failed:
        print(f"take.py: {result['id']} {result['status']}: {'; '.join(result.get('reasons') or [])}", file=sys.stderr)
    print(f"take.py: {len(written)} written, {len(same)} unchanged, {len(failed)} failed or skipped.")
    if failed:
        code = max(code, 1)
    return code


if __name__ == "__main__":
    sys.exit(main())
