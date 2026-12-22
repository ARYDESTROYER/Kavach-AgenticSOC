#!/usr/bin/env python3
"""Check the key guides' official documentation links over the network.

Round 21 KGD-D22. Run it by hand before a release, where the network allows; it never
runs in CI (CI egress is restricted). It reads every guide in ``docs/guides/keys/`` (ready
and held) through ``scripts/build_key_guides.py`` and asks each distinct link once: a
``HEAD`` request, then a ``GET`` when the server refuses ``HEAD``, following redirects. A
link passes on a 2xx answer after redirects. Nothing is written; the report goes to
standard output and the exit status is 0 when every link passes, 1 otherwise, 2 when the
guides cannot be read.

The requests carry a generic client name and nothing about the deployment. Vendor sites
sometimes refuse automated clients (403, 429); the report says so, and a person checks
those links in a browser.
"""

from __future__ import annotations

import argparse
import sys
import urllib.error
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import build_key_guides as guides  # noqa: E402

USER_AGENT = "agentic-soc-guide-link-check"
TIMEOUT_S = 15.0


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
    args = parser.parse_args(argv)
    try:
        loaded = guides.load_guides(args.root.resolve())
    except (guides.GuideError, guides.SetupError) as exc:
        print(f"check_guide_links: {exc}", file=sys.stderr)
        return 2
    seen: dict[str, list[str]] = {}
    for guide in loaded:
        for link in guide["links"]:
            seen.setdefault(link["href"], []).append(guide["id"])
    failures = 0
    for url in sorted(seen):
        ok, detail = check_link(url)
        failures += 0 if ok else 1
        print(f"{'ok  ' if ok else 'FAIL'} {url} ({', '.join(seen[url])}): {detail}")
    print(f"{len(seen) - failures} of {len(seen)} link(s) answered")
    return 1 if failures else 0


if __name__ == "__main__":
    raise SystemExit(main())
