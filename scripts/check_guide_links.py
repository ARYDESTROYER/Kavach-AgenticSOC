#!/usr/bin/env python3
"""Check the key guides' official documentation links over the network.

Round 21 KGD-D22. Run it by hand before a release, where the network allows; it never
runs in CI (CI egress is restricted). It reads every guide in ``docs/guides/keys/`` (ready
and held) through ``scripts/build_key_guides.py`` and asks each distinct address once: a
``HEAD`` request, then a ``GET`` when the server refuses ``HEAD``, following redirects. An
address passes on a 2xx answer after redirects. Nothing is written; the report goes to
standard output and the exit status is 0 when every address passes, 1 otherwise, 2 when
the guides or the extra list cannot be read.

The addresses are the guides' official links and the vendor pages their steps send a
person to (a code span such as `virustotal.com/gui/my-apikey`, asked over https). The
links the Console shows beside the same fields (a manifest's ``docs_url`` and each field's
``help_link``) live in the backend, which this stdlib script never imports: list them with
the backend's test environment, then pass the file with ``--extra``::

    cd backend && KEY_GUIDE_LINKS_OUT=<file> python -m pytest -q tests/test_key_guides.py -k manifest_links
    python scripts/check_guide_links.py --extra <file>

The requests carry a generic client name and nothing about the deployment. Vendor sites
sometimes refuse automated clients (403, 429); the report says so, and a person checks
those links in a browser.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
import urllib.error
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import build_key_guides as guides  # noqa: E402

USER_AGENT = "agentic-soc-guide-link-check"
TIMEOUT_S = 15.0

#: A vendor address written as a code span in step text, such as
#: `virustotal.com/gui/my-apikey`. The top-level domains keep configuration keys such as
#: `encoding.codec` out; the documentation example domains are never asked.
ADDRESS_RE = re.compile(r"(?:[a-z0-9-]+\.)+(?:com|io|ch|org|net|dev|co|ai)(?:/[^\s`]*)?")
EXAMPLE_DOMAINS = ("example.com", "example.org", "example.net")


def step_addresses(guide: dict) -> list[tuple[str, str]]:
    """``(https address, where)`` for each vendor address a guide's steps name."""
    out = []
    for number, step in enumerate(guide["steps"], 1):
        for span in re.findall(r"`([^`]*)`", step["text"]):
            if not ADDRESS_RE.fullmatch(span):
                continue
            host = span.split("/", 1)[0]
            if any(host == domain or host.endswith("." + domain) for domain in EXAMPLE_DOMAINS):
                continue
            out.append((f"https://{span}", f"{guide['id']} step {number}"))
    return out


def read_extra(path: Path) -> list[str]:
    """The ``--extra`` file: a JSON list of https addresses."""
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise ValueError(f"cannot read {path}: {exc}") from None
    if not isinstance(data, list) or not all(isinstance(u, str) and u.startswith("https://") for u in data):
        raise ValueError(f"{path} must be a JSON list of https addresses")
    return data


def _ask(url: str, method: str) -> tuple[int | None, str]:
    request = urllib.request.Request(url, method=method, headers={"User-Agent": USER_AGENT})
    try:
        with urllib.request.urlopen(request, timeout=TIMEOUT_S) as response:  # noqa: S310 (https only)
            return response.status, response.geturl()
    except urllib.error.HTTPError as exc:
        return exc.code, url
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        reason = getattr(exc, "reason", exc)
        return None, f"{type(exc).__name__}: {reason}"


def check_link(url: str) -> tuple[bool, str]:
    status, where = _ask(url, "HEAD")
    if status in (403, 405, 501) or status is None:
        status, where = _ask(url, "GET")
    if status is None:
        return False, f"no answer ({where})"
    if 200 <= status < 300:
        moved = f", now at {where}" if where != url else ""
        return True, f"HTTP {status}{moved}"
    if status in (401, 403, 429):
        return False, f"HTTP {status} (the site may refuse automated clients; check it in a browser)"
    return False, f"HTTP {status}"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=(__doc__ or "").split("\n", 1)[0])
    parser.add_argument("--root", type=Path, default=guides.ROOT, help="another tree")
    parser.add_argument("--extra", type=Path, default=None,
                        help="a JSON list of more https addresses (the manifest links, see above)")
    args = parser.parse_args(argv)
    try:
        loaded = guides.load_guides(args.root.resolve())
        extra = read_extra(args.extra) if args.extra else []
    except (guides.GuideError, guides.SetupError, ValueError) as exc:
        print(f"check_guide_links: {exc}", file=sys.stderr)
        return 2
    seen: dict[str, list[str]] = {}
    for guide in loaded:
        for link in guide["links"]:
            seen.setdefault(link["href"], []).append(guide["id"])
        for url, where in step_addresses(guide):
            seen.setdefault(url, []).append(where)
    for url in extra:
        seen.setdefault(url, []).append("extra")
    failures = 0
    for url in sorted(seen):
        ok, detail = check_link(url)
        failures += 0 if ok else 1
        print(f"{'ok  ' if ok else 'FAIL'} {url} ({', '.join(seen[url])}): {detail}")
    print(f"{len(seen) - failures} of {len(seen)} address(es) answered")
    return 1 if failures else 0


if __name__ == "__main__":
    raise SystemExit(main())
