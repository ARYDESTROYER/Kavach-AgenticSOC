#!/usr/bin/env python3
"""Offline tests of the key guide generator (``scripts/build_key_guides.py``).

Round 21 KGD SPEC 11.2. Standard library only; run with
``python scripts/test_build_key_guides.py`` from the repository root (the docs lane does).
"""

from __future__ import annotations

import contextlib
import copy
import datetime as dt
import io
import json
import os
import shutil
import sys
import tempfile
import tomllib
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))

import build_key_guides as gen  # noqa: E402
import check_guide_links as links  # noqa: E402

ROOT = gen.ROOT
#: The fixed date of the synthetic guides below (``base_guide``).
TODAY = dt.date(2026, 12, 22)


def checked_dates(root: Path = ROOT) -> list[dt.date]:
    """Every ``verified_on`` in a tree's guide data, read straight from the TOML files."""
    return [tomllib.loads(path.read_text(encoding="utf-8"))["guide"]["verified_on"]
            for path in sorted((root / gen.GUIDE_DIR).glob("*.toml"))]


def tree_today(root: Path = ROOT) -> dt.date:
    """The date the tests on the real guide data use: ``TODAY`` or the newest
    ``verified_on``, whichever is later. A maintainer who checks a guide again moves its
    date forward; the generator refuses a date after its today, so a fixed date would turn
    that re-check into failures."""
    return max([TODAY, *checked_dates(root)])


#: The date for the tests that load the real tree.
TREE_TODAY = tree_today()


def base_guide(**overrides: object) -> dict:
    """A small valid guide (as parsed TOML) with one drawing and one code step."""
    guide = {
        "id": "test-guide",
        "title": "Create a test key",
        "status": "ready",
        "page": "administration",
        "order": 5,
        "verified_on": TODAY,
        "verified_against": "the test documentation",
        "warnings": ["Copy the key before you close the page."],
        "applies_to": [{"surface": "secret", "id": "openai_api_key"}],
        "links": [{"label": "Test page", "href": "https://help.openai.com/en/articles/1", "publisher": "OpenAI help"}],
        "steps": [
            {"text": "Open **API keys** (1) and select **Create** (2).", "figure": {"frame": "keys"}},
            {"text": "Paste it into `the field`.", "code": {"language": "bash", "body": "echo YOUR_KEY"}},
        ],
        "frames": [{
            "id": "keys",
            "title": "Step 1: open API keys",
            "alt": "A drawing of a vendor menu with API keys highlighted (1) and a Create button (2).",
            "path": ["Vendor", "API keys"],
            "heading": "API keys",
            "menu": [{"label": "Profile"}, {"label": "API keys", "hot": True, "id": "keys"}],
            "rows": [{"kind": "button", "id": "create", "label": "Create", "primary": True}],
            "callouts": [{"n": 1, "at": "keys"}, {"n": 2, "at": "create"}],
        }],
    }
    guide.update(overrides)
    return {"schema": 1, "guide": guide}


def check(data: dict, stem: str = "test-guide", *, manifest: dict | None = None, root: Path = ROOT) -> dict:
    return gen._check_guide(copy.deepcopy(data), stem, "test-guide.toml", TODAY, manifest or {}, root)


def frame(**overrides: object) -> dict:
    """A frame without a menu, for layout tests."""
    value = {"id": "f", "title": "A test drawing", "alt": "A drawing of a test form with a field (1).",
             "path": ["Vendor"], "heading": None, "menu": [], "rows": [], "callouts": []}
    value.update(overrides)
    return value


def webp(width: int, height: int) -> bytes:
    """A minimal VP8X WebP header that ``_webp_size`` reads."""
    return (b"RIFF" + (22).to_bytes(4, "little") + b"WEBP" + b"VP8X" + (10).to_bytes(4, "little")
            + b"\x00\x00\x00\x00" + (width - 1).to_bytes(3, "little") + (height - 1).to_bytes(3, "little"))


def copy_tree(target: Path) -> None:
    """The real guide data and its generated outputs, copied into ``target``."""
    for rel in (gen.GUIDE_DIR, gen.ASSET_DIR):
        if (ROOT / rel).is_dir():
            shutil.copytree(ROOT / rel, target / rel)
    # The screenshot manifest names the console pictures' pairs (KGD part 2).
    for rel in (*gen.PAGE_OUTPUTS.values(), gen.GUIDES_JSON, gen.INDEX_JSON, gen.SCREENSHOT_MANIFEST):
        (target / rel).parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(ROOT / rel, target / rel)


def run_main(*args: str) -> tuple[int, str, str]:
    out, err = io.StringIO(), io.StringIO()
    with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
        code = gen.main(list(args))
    return code, out.getvalue(), err.getvalue()


class TreeTests(unittest.TestCase):
    def test_renders_deterministically(self) -> None:
        guides = gen.load_guides(ROOT, today=TREE_TODAY)
        first = gen.render(guides)
        second = gen.render(gen.load_guides(ROOT, today=TREE_TODAY))
        self.assertEqual(first, second)
        self.assertTrue(any(path.endswith(".svg") for path in first))

    def test_check_passes_on_the_tree(self) -> None:
        code, out, err = run_main("--check", "--today", TREE_TODAY.isoformat())
        self.assertEqual(code, 0, err)
        self.assertIn("Key guides are current", out)

    def test_check_finds_a_stale_svg(self) -> None:
        with tempfile.TemporaryDirectory() as raw:
            root = Path(raw)
            copy_tree(root)
            stale = root / gen.ASSET_DIR / "gone-guide" / "old-light.svg"
            stale.parent.mkdir(parents=True)
            stale.write_text("<svg/>", encoding="utf-8")
            code, _out, err = run_main("--check", "--root", str(root), "--today", TREE_TODAY.isoformat())
            self.assertEqual(code, 1)
            self.assertIn("docs/assets/guides/gone-guide/old-light.svg is a stale drawing", err)
            # The write mode removes it and says so.
            code, _out, err = run_main("--root", str(root), "--today", TREE_TODAY.isoformat())
            self.assertEqual(code, 0, err)
            self.assertFalse(stale.exists())
            self.assertIn("removed docs/assets/guides/gone-guide/old-light.svg (no ready guide writes it)", err)

    def test_check_finds_a_changed_output(self) -> None:
        with tempfile.TemporaryDirectory() as raw:
            root = Path(raw)
            copy_tree(root)
            page = root / gen.PAGE_OUTPUTS["sources"]
            page.write_text(page.read_text(encoding="utf-8") + "edited\n", encoding="utf-8")
            code, _out, err = run_main("--check", "--root", str(root), "--today", TREE_TODAY.isoformat())
            self.assertEqual(code, 1)
            self.assertIn("docs/sources/keys.md is stale", err)

    def test_check_finds_an_unused_console_webp(self) -> None:
        with tempfile.TemporaryDirectory() as raw:
            root = Path(raw)
            copy_tree(root)
            unused = root / gen.CONSOLE_DIR / "x.webp"
            unused.parent.mkdir(parents=True, exist_ok=True)
            unused.write_bytes(webp(1216, 760))
            code, _out, err = run_main("--check", "--root", str(root), "--today", TREE_TODAY.isoformat())
            self.assertEqual(code, 1)
            self.assertIn("docs/assets/guides/console/x.webp is a console picture no ready guide uses", err)

    def test_a_setup_error_exits_2(self) -> None:
        with tempfile.TemporaryDirectory() as raw:
            code, _out, err = run_main("--check", "--root", raw)
            self.assertEqual(code, 2)
            self.assertIn("is not a folder", err)

    def test_age_warning_uses_today(self) -> None:
        ready = [g for g in gen.load_guides(ROOT, today=TREE_TODAY) if g["status"] == "ready"]
        oldest = min(g["verified_on"] for g in ready)
        # 181 days after the oldest check, or later when a newer guide's date requires it
        # (the generator refuses a date after its today).
        late = max(oldest + dt.timedelta(days=181), TREE_TODAY)
        days = (late - oldest).days
        with mock.patch.dict(os.environ, {"GITHUB_ACTIONS": ""}):
            code, out, err = run_main("--check", "--today", late.isoformat())
        self.assertEqual(code, 0, err)
        self.assertIn(f"was checked {days} days ago. Check it again before the next release.", err)
        self.assertIn("python scripts/build_key_guides.py", err)
        self.assertIn("python scripts/check_guide_links.py", err)
        self.assertNotIn("::warning", out)
        on_time = oldest + dt.timedelta(days=180)
        if on_time >= TREE_TODAY:
            code, _out, err = run_main("--check", "--today", on_time.isoformat())
            self.assertEqual(code, 0, err)
            self.assertNotIn("days ago", err)

    def test_age_warning_names_the_file_and_annotates_in_github_actions(self) -> None:
        guide = check(base_guide())
        due = TODAY + dt.timedelta(days=181)
        warnings = gen.age_warnings([guide], due)
        self.assertEqual(len(warnings), 1)
        file, message = warnings[0]
        self.assertEqual(file, "test-guide.toml")
        self.assertTrue(message.startswith(
            "test-guide was checked 181 days ago. Check it again before the next release. "), message)
        self.assertIn("update verified_on in test-guide.toml", message)
        self.assertEqual(gen.age_warnings([guide], TODAY + dt.timedelta(days=180)), [])
        for environment, annotated in (("true", True), ("", False)):
            out, err = io.StringIO(), io.StringIO()
            with mock.patch.dict(os.environ, {"GITHUB_ACTIONS": environment}), \
                    contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
                gen._print_age_warnings(warnings)
            self.assertIn(f"build_key_guides: {message}", err.getvalue())
            annotation = f"::warning file=test-guide.toml,title=Key guide check is due::{message}"
            self.assertEqual(annotation in out.getvalue(), annotated)

    def test_tree_dates_follow_a_guide_checked_again(self) -> None:
        """Moving one guide's ``verified_on`` past ``TODAY`` (a re-check) keeps the tree
        tests valid: they use the newest date, and the regenerated tree is current."""
        with tempfile.TemporaryDirectory() as raw:
            root = Path(raw)
            copy_tree(root)
            path = root / gen.GUIDE_DIR / "greynoise-key.toml"
            text = path.read_text(encoding="utf-8")
            checked = tomllib.loads(text)["guide"]["verified_on"].isoformat()
            later = TREE_TODAY + dt.timedelta(days=24)
            path.write_text(text.replace(f"verified_on = {checked}", f"verified_on = {later.isoformat()}", 1),
                            encoding="utf-8")
            self.assertEqual(tree_today(root), later)
            # With the old fixed date the generator refuses the re-checked guide ...
            code, _out, err = run_main("--check", "--root", str(root), "--today", TREE_TODAY.isoformat())
            self.assertEqual(code, 1)
            self.assertIn("is after today", err)
            # ... with the newest date it regenerates and is current.
            code, _out, err = run_main("--root", str(root), "--today", tree_today(root).isoformat())
            self.assertEqual(code, 0, err)
            code, out, err = run_main("--check", "--root", str(root), "--today", tree_today(root).isoformat())
            self.assertEqual(code, 0, err)
            self.assertIn("Key guides are current", out)

    def test_held_guides_are_not_rendered(self) -> None:
        guides = gen.load_guides(ROOT, today=TREE_TODAY)
        held = [g["id"] for g in guides if g["status"] == "held"]
        self.assertEqual(sorted(held), ["opensearch-read-user", "wazuh-read-user"])
        outputs = gen.render(guides)
        everything = "\n".join(text for text in outputs.values())
        for guide_id in held:
            self.assertNotIn(guide_id, everything)

    def test_outputs_never_depend_on_today(self) -> None:
        early = gen.render(gen.load_guides(ROOT, today=TREE_TODAY))
        late = gen.render(gen.load_guides(ROOT, today=TREE_TODAY + dt.timedelta(days=1200)))
        self.assertEqual(early, late)


class FieldRuleTests(unittest.TestCase):
    def assertRefused(self, data: dict, pattern: str, **kwargs: object) -> None:
        with self.assertRaisesRegex(gen.GuideError, pattern):
            check(data, **kwargs)  # type: ignore[arg-type]

    def test_the_base_guide_is_valid(self) -> None:
        guide = check(base_guide())
        self.assertEqual(guide["id"], "test-guide")

    def test_refuses_unknown_keys(self) -> None:
        self.assertRefused(base_guide(colour="blue"), r"unknown keys \['colour'\]")
        data = base_guide()
        data["extra"] = 1
        self.assertRefused(data, r"unknown keys \['extra'\]")
        data = base_guide()
        data["guide"]["steps"][0]["note"] = "x"
        self.assertRefused(data, r"steps\[0\]: unknown keys")
        data = base_guide()
        data["guide"]["frames"][0]["rows"][0]["colour"] = "red"
        self.assertRefused(data, r"rows\[0\]: unknown keys")

    def test_refuses_bad_ids(self) -> None:
        self.assertRefused(base_guide(id="Test_Guide"), r"guide.id: must match")
        self.assertRefused(base_guide(id="ab"), r"guide.id: must match")
        self.assertRefused(base_guide(id="other-guide"), r"must equal the file name")
        data = base_guide()
        data["guide"]["frames"][0]["id"] = "Keys"
        self.assertRefused(data, r"frames\[0\].id: must match")

    def test_refuses_markup_and_urls(self) -> None:
        for text, reason in (
            ("Open <b>keys</b> now", r"markup"),
            ("Open https://example.com now", r"raw URL"),
            ("Open www.example.com now", r"raw URL"),
            ("Open [keys](somewhere) now", r"Markdown link|square bracket"),
            ("Open **keys now", r"unclosed \*\*"),
            ("Open *keys* now", r"lone \*"),
            ("Open _keys_ now", r"word edge"),
            ("Open {#id} now", r"brace"),
            ("Open &amp; now", r"HTML entity"),
        ):
            data = base_guide()
            data["guide"]["steps"][1]["text"] = text
            self.assertRefused(data, reason)
        self.assertRefused(base_guide(title="A `code` title"), r"only step text may carry")

    def test_refuses_brackets_and_padded_marks(self) -> None:
        for field, text, reason in (
            ("text", "Open the keys [here now.", r"square bracket"),
            ("text", "Open the keys here] now.", r"square bracket"),
            ("warning", "Copy the key ] before you close the page.", r"square bracket"),
            ("text", "Open ** API keys** now.", r"empty or padded"),
            ("text", "Open **API keys ** now.", r"empty or padded"),
            ("text", "Open **** now.", r"empty or padded"),
        ):
            data = base_guide()
            if field == "warning":
                data["guide"]["warnings"] = [text]
            else:
                data["guide"]["steps"][1]["text"] = text
            self.assertRefused(data, reason)

    def test_refuses_american_spelling_in_our_words(self) -> None:
        for field, text in (
            ("title", "Organize a test key"),
            ("warning", "The key is authorized for reading only."),
            ("text", "Choose the color of the key."),
            ("text", "Check the behavior of the key."),
            ("text", "Open Demo Mode first."),
            ("alt", "A drawing of a vendor menu where you customize API keys (1) and Create (2)."),
            ("frame title", "Step 1: organize the keys"),
        ):
            data = base_guide()
            if field == "title":
                data["guide"]["title"] = text
            elif field == "warning":
                data["guide"]["warnings"] = [text]
            elif field == "alt":
                data["guide"]["frames"][0]["alt"] = text
            elif field == "frame title":
                data["guide"]["frames"][0]["title"] = text
            else:
                data["guide"]["steps"][1]["text"] = text
            self.assertRefused(data, r"American spelling", )
        # Code keeps its spelling, and so do a vendor's own words: a ** label, a drawing's
        # labels and an official page's title.
        data = base_guide()
        data["guide"]["steps"][1]["text"] = "Send `Authorization: Bearer` and open **Organization settings**."
        data["guide"]["frames"][0]["menu"][0]["label"] = "Organization"
        data["guide"]["frames"][0]["rows"].append({"kind": "field", "label": "Authorization", "value": "Bearer"})
        data["guide"]["links"][0]["label"] = "Organization API keys"
        check(data)

    def test_refuses_dashes_and_hidden_characters(self) -> None:
        for title, reason in (
            ("Create a test \u2014 key", "em dash"),
            ("Create a test \u2013 key", "en dash"),
            ("Create a\u00a0test key", "no-break space"),
            ("Create a\u200btest key", "hidden character"),
        ):
            self.assertRefused(base_guide(title=title), reason)
        self.assertRefused(base_guide(title="Round 21 test key"), "Round")
        self.assertRefused(base_guide(title="Create a playbook key"), "playbook")

    def test_refuses_compatibility_names_outside_env_vars(self) -> None:
        data = base_guide()
        data["guide"]["steps"][1]["text"] = "Set `TLSOC_OPENAI_API_KEY` in the .env file."
        check(data)
        for text in ("Name the key tlsoc-reader.", "Use the TLSOC index.", "Set `tlsoc_ro` here."):
            data["guide"]["steps"][1]["text"] = text
            self.assertRefused(data, "tlsoc")
        data = base_guide()
        data["guide"]["steps"][1]["code"]["body"] = '{"name": "tlsoc-readonly"}'
        self.assertRefused(data, "tlsoc")
        data = base_guide()
        data["guide"]["frames"][0]["rows"].append({"kind": "field", "label": "Name", "value": "tlsoc_ro"})
        self.assertRefused(data, "tlsoc")

    def test_refuses_link_hosts_and_shapes(self) -> None:
        for href, reason in (
            ("http://help.openai.com/x", "https address"),
            ("https://user@help.openai.com/x", "user info"),
            ("https://help.openai.com:8443/x", "port"),
            ("https://help.openai.com/x?key=1", "https address"),
            ("https://evil.example/x", "not an official documentation host"),
        ):
            data = base_guide()
            data["guide"]["links"][0]["href"] = href
            self.assertRefused(data, reason)
        data = base_guide()
        data["guide"]["links"][0]["href"] = "https://help.openai.com/x#section-2"
        check(data)

    def test_refuses_code_limits(self) -> None:
        for body, reason in (
            ("x" * 2001, "at most 2000"),
            ("\n".join("x" for _ in range(41)), "41 lines"),
            ("y" * 101, "101 characters, at most 100"),
            ("caf\u00e9", "printable ASCII"),
            ("a\tb", "printable ASCII"),
            ("ends with a space ", "ends with a space"),
            ('api_key: "AbCdEfGhIjKlMnOpQrStUvWxYz012345"', "credential-shaped"),
            ("token=0123456789abcdef0123456789", "credential-shaped"),
        ):
            data = base_guide()
            data["guide"]["steps"][1]["code"]["body"] = body
            self.assertRefused(data, reason)
        data = base_guide()
        data["guide"]["steps"][1]["code"]["body"] = "Authorization: Bearer YOUR_TOKEN\napi_key: YOUR_KEY"
        check(data)
        data["guide"]["steps"][1]["code"]["language"] = "python"
        self.assertRefused(data, "language")

    def test_refuses_a_real_looking_drawing_value(self) -> None:
        data = base_guide()
        data["guide"]["frames"][0]["rows"].append(
            {"kind": "field", "label": "Key", "value": "q8Zr2LkP0aVbN4mXyT7cW1sD"})
        self.assertRefused(data, "looks like a real key")
        for placeholder in gen.FRAME_PLACEHOLDERS:
            data["guide"]["frames"][0]["rows"][-1]["value"] = placeholder
            check(data)

    def test_callouts_must_be_named_in_step_text(self) -> None:
        data = base_guide()
        data["guide"]["steps"][0]["text"] = "Open **API keys** (1) and select **Create**."
        self.assertRefused(data, r"names callouts \[1\] but frame 'keys' has \[1, 2\]")
        data["guide"]["steps"][0]["text"] = "Open **API keys** (1), **Create** (2) and (3)."
        self.assertRefused(data, r"names callouts \[1, 2, 3\]")
        data = base_guide()
        data["guide"]["steps"][1]["text"] = "Paste it (1)."
        self.assertRefused(data, r"has no drawing")

    def test_a_frame_is_used_by_exactly_one_step(self) -> None:
        data = base_guide()
        data["guide"]["steps"][1]["figure"] = {"frame": "keys"}
        data["guide"]["steps"][1]["text"] = "Open **API keys** (1) and select **Create** (2) again."
        self.assertRefused(data, "exactly one step")
        data = base_guide()
        data["guide"]["steps"][0] = {"text": "Open the page."}
        self.assertRefused(data, "exactly one step")

    def test_patterns_placeholder_must_appear(self) -> None:
        data = base_guide()
        data["guide"]["steps"][1]["code"] = {"language": "json", "body": '{"names": ["all-logs-*"]}',
                                             "patterns": "all-logs-*"}
        check(data)
        data["guide"]["steps"][1]["code"]["patterns"] = "logs-*"
        self.assertRefused(data, r'\["logs-\*"\] must appear')

    def test_alt_rules(self) -> None:
        for alt, reason in (
            ("Too short to say anything.", "at least 40"),
            ("Image of a vendor menu with API keys highlighted and a Create button.", "never starts"),
            ("Screenshot of a vendor menu with API keys highlighted and a button.", "never starts"),
            ("x" * 301, "at most 300"),
        ):
            data = base_guide()
            data["guide"]["frames"][0]["alt"] = alt
            self.assertRefused(data, reason)
        data = base_guide()
        data["guide"]["frames"][0]["alt"] = "A drawing of a form that reads all-logs-* with a button (1)."
        check(data)

    def test_targets_and_pages(self) -> None:
        self.assertRefused(base_guide(applies_to=[{"surface": "secret", "id": "x", "field": "y"}]),
                           "not allowed for a secret")
        self.assertRefused(base_guide(applies_to=[{"surface": "source", "id": "elasticsearch"}]),
                           "required for a source")
        self.assertRefused(base_guide(applies_to=[{"surface": "sso", "id": "okta", "field": "client_id"}]),
                           "an sso target")
        self.assertRefused(base_guide(applies_to=[{"surface": "web", "id": "x"}]), "surface")
        self.assertRefused(
            base_guide(applies_to=[{"surface": "source", "id": "webhook", "field": "token"}]),
            "must be 'sources'")

    def test_dates(self) -> None:
        self.assertRefused(base_guide(verified_on=dt.date(2027, 1, 1)), "after today")
        self.assertRefused(base_guide(verified_on="2026-12-22"), "TOML date")

    def test_console_figure_needs_a_manifest_pair(self) -> None:
        alt = "The Key section of a provider panel in this Console with the key field and its Save button."
        with tempfile.TemporaryDirectory() as raw:
            root = Path(raw)
            manifest = {}
            for theme in ("light", "dark"):
                out = f"docs/assets/guides/console/guide-x-{theme}.webp"
                manifest[f"guide-x-{theme}"] = {
                    "id": f"guide-x-{theme}", "out": out, "scene": "fresh", "theme": theme,
                    "crop": {"selector": "[data-x]", "box": [608, 380], "top": 16},
                }
                (root / out).parent.mkdir(parents=True, exist_ok=True)
                (root / out).write_bytes(webp(1216, 760))
            data = base_guide()
            data["guide"]["steps"][1]["figure"] = {"console": "guide-x", "alt": alt}
            # Review KX-15: a Console picture is titled like a drawing, by its own step.
            self.assertRefused(data, "title", manifest=manifest, root=root)
            for wrong_title in ("In this Console", "Step 3: paste the key and select Save"):
                data["guide"]["steps"][1]["figure"]["title"] = wrong_title
                self.assertRefused(data, "must start 'Step 2: '", manifest=manifest, root=root)
            data["guide"]["steps"][1]["figure"]["title"] = "Step 2: paste the key and select Save"
            guide = check(data, manifest=manifest, root=root)
            images = guide["steps"][1]["figure"]["images"]
            self.assertEqual((images["light"]["width"], images["light"]["height"]), (608, 380))
            self.assertEqual(images["dark"]["src"], "assets/guides/console/guide-x-dark.webp")
            figure = gen._figure_json(guide, guide["steps"][1])
            self.assertEqual(figure["kind"], "console")
            self.assertEqual(figure["title"], "Step 2: paste the key and select Save")
            self.assertNotIn("bytes", figure["light"])
            wrong = copy.deepcopy(manifest)
            wrong["guide-x-dark"]["crop"]["box"] = [736, 460]
            self.assertRefused(data, r"crop box \[608, 380\]", manifest=wrong, root=root)
            missing = {"guide-x-light": manifest["guide-x-light"]}
            self.assertRefused(data, "guide-x-dark is not a target", manifest=missing, root=root)
            (root / "docs/assets/guides/console/guide-x-dark.webp").write_bytes(b"x" * 250_001)
            self.assertRefused(data, "at most 250,000", manifest=manifest, root=root)
            data["guide"]["steps"][1]["text"] = "Paste it (1)."
            self.assertRefused(data, "a Console picture has none", manifest=manifest, root=root)

    def test_cross_guide_rules(self) -> None:
        with tempfile.TemporaryDirectory() as raw:
            root = Path(raw)
            folder = root / gen.GUIDE_DIR
            folder.mkdir(parents=True)
            # Both guides end in a console picture: its manifest pair and files come along.
            (root / gen.SCREENSHOT_MANIFEST).parent.mkdir(parents=True)
            shutil.copy2(ROOT / gen.SCREENSHOT_MANIFEST, root / gen.SCREENSHOT_MANIFEST)
            shutil.copytree(ROOT / gen.CONSOLE_DIR, root / gen.CONSOLE_DIR)
            source = (ROOT / gen.GUIDE_DIR / "elastic-cloud-endpoint.toml").read_text(encoding="utf-8")
            (folder / "elastic-cloud-endpoint.toml").write_text(source, encoding="utf-8")
            with self.assertRaisesRegex(gen.GuideError, "is not another ready guide"):
                gen.load_guides(root, today=TREE_TODAY)
            target = (ROOT / gen.GUIDE_DIR / "elasticsearch-read-key.toml").read_text(encoding="utf-8")
            (folder / "elasticsearch-read-key.toml").write_text(target, encoding="utf-8")
            gen.load_guides(root, today=TREE_TODAY)
            twin = target.replace('id = "elasticsearch-read-key"', 'id = "elasticsearch-read-twin"')
            (folder / "elasticsearch-read-twin.toml").write_text(twin, encoding="utf-8")
            with self.assertRaisesRegex(gen.GuideError, "already has the ready guide"):
                gen.load_guides(root, today=TREE_TODAY)


class FrameTests(unittest.TestCase):
    def test_text_estimate(self) -> None:
        self.assertEqual(gen.CHAR_TENTHS, {"body": 72, "body_bold": 76, "small": 66, "heading": 92, "mono": 72})
        self.assertEqual(gen.estimate("abc", "body"), 22)       # 21.6 rounded up
        self.assertEqual(gen.estimate("abcde", "body"), 36)     # exactly 36.0
        self.assertEqual(gen.estimate("a", "heading"), 10)      # 9.2 rounded up
        self.assertEqual(gen.estimate("a" * 10, "small"), 66)
        self.assertEqual(gen.estimate("a" * 3, "body_bold"), 23)
        self.assertEqual(gen.estimate("a" * 60, "mono"), 432)
        # A 48-character value fits the 368 px content width beside a menu ...
        menu = [{"label": "Keys", "hot": False, "id": None}]
        fits = frame(menu=menu, rows=[{"kind": "field", "id": None, "label": "Key", "value": "v" * 48}])
        gen.layout_frame(fits)
        # ... but not with a label longer than the content width.
        refused = frame(menu=menu, rows=[{"kind": "field", "id": None, "label": "L" * 56, "value": "v" * 48}])
        with self.assertRaisesRegex(gen.GuideError, "label is wider"):
            gen.layout_frame(refused)

    def test_frame_limits_at_640(self) -> None:
        data = base_guide()
        data["guide"]["frames"][0]["path"] = ["A" * 30, "B" * 30, "C" * 20]
        with self.assertRaisesRegex(gen.GuideError, "characters joined, at most 80"):
            check(data)
        data = base_guide()
        data["guide"]["frames"][0]["menu"][0]["label"] = "M" * 23
        with self.assertRaisesRegex(gen.GuideError, "at most 22"):
            check(data)
        data = base_guide()
        data["guide"]["frames"][0]["rows"].append({"kind": "code", "text": "c" * 49})
        with self.assertRaisesRegex(gen.GuideError, "49 characters, at most 48"):
            check(data)
        data = base_guide()
        data["guide"]["frames"][0]["rows"][0]["label"] = "B" * 41
        with self.assertRaisesRegex(gen.GuideError, "at most 40"):
            check(data)
        data = base_guide()
        data["guide"]["frames"][0]["rows"].append({"kind": "field", "label": "Key", "value": "v" * 49})
        with self.assertRaisesRegex(gen.GuideError, "at most 48"):
            check(data)

    def test_refuses_frame_limits(self) -> None:
        tall = [{"kind": "code", "text": "\n".join("x" for _ in range(8))} for _ in range(4)]
        data = base_guide()
        data["guide"]["frames"][0]["rows"] = data["guide"]["frames"][0]["rows"] + tall
        with self.assertRaisesRegex(gen.GuideError, "pixels tall, at most 560"):
            check(data)
        data = base_guide()
        data["guide"]["frames"][0]["rows"] = [{"kind": "note", "text": "n"}] * 9
        with self.assertRaisesRegex(gen.GuideError, "1 to 8 entries"):
            check(data)
        data = base_guide()
        data["guide"]["frames"][0]["menu"][0]["hot"] = True
        with self.assertRaisesRegex(gen.GuideError, "at most one hot item"):
            check(data)
        data = base_guide()
        data["guide"]["frames"][0]["rows"].append({"kind": "note", "text": " ".join(["word"] * 30)})
        with self.assertRaisesRegex(gen.GuideError, "wraps to more than 2 lines"):
            check(data)
        data = base_guide()
        data["guide"]["frames"][0]["callouts"][1]["n"] = 3
        with self.assertRaisesRegex(gen.GuideError, "without gaps"):
            check(data)
        data = base_guide()
        data["guide"]["frames"][0]["callouts"][1]["at"] = "nowhere"
        with self.assertRaisesRegex(gen.GuideError, "names no row or menu item"):
            check(data)
        # Two callouts closer than a circle's width overlap; a callout past the edge leaves.
        crowded = base_guide()
        crowded["guide"]["frames"][0]["menu"] = [{"label": "Keys", "hot": True, "id": "keys"},
                                                 {"label": "More", "id": "create"}]
        crowded["guide"]["frames"][0]["rows"] = [{"kind": "note", "text": "Nothing here."}]
        with mock.patch.object(gen, "MENU_ITEM_HEIGHT", 20):
            with self.assertRaisesRegex(gen.GuideError, "callouts 1 and 2 overlap"):
                check(crowded)
        with mock.patch.object(gen, "GUTTER_X", 635):
            data = base_guide()
            data["guide"]["frames"][0]["rows"][0]["align"] = "right"
            with self.assertRaisesRegex(gen.GuideError, "callout 2 leaves the frame"):
                check(data)

    def test_callout_positions(self) -> None:
        rows = [
            {"kind": "field", "id": "f", "label": "Name", "value": "x"},
            {"kind": "toggle", "id": "t", "label": "Listen", "on": True},
            {"kind": "button", "id": "bl", "label": "Add", "primary": True, "align": "left"},
            {"kind": "button", "id": "br", "label": "Save", "primary": False, "align": "right"},
            {"kind": "code", "id": "c", "lines": ["{}"]},
            {"kind": "note", "id": "n", "lines": ["A note."]},
        ]
        callouts = [{"n": i + 1, "at": r["id"]} for i, r in enumerate(rows)]
        lay = gen.layout_frame(frame(rows=rows, callouts=callouts))
        by_n = {c["n"]: c for c in lay["circles"]}
        self.assertEqual(by_n[1]["cx"], 622)   # full-width field
        toggle_edge = 24 + 44 + gen.estimate("Listen", "body")
        self.assertEqual(by_n[2]["cx"], toggle_edge + 29)
        add_width = gen.estimate("Add", "body_bold") + 32
        self.assertEqual(by_n[3]["cx"], 24 + add_width + 29)
        self.assertEqual(by_n[4]["cx"], 622)   # right-aligned button
        self.assertEqual(by_n[5]["cx"], 622)
        self.assertEqual(by_n[6]["cx"], 622)
        menu = [{"label": "Keys", "hot": True, "id": "k"}]
        lay = gen.layout_frame(frame(menu=menu, rows=[rows[5]], callouts=[{"n": 1, "at": "k"}]))
        self.assertEqual(lay["circles"][0]["cx"], 202)
        # A long toggle label puts its circle in the gutter, never past it.
        long_toggle = [{"kind": "toggle", "id": "t", "label": "L" * 74, "on": False}]
        lay = gen.layout_frame(frame(rows=long_toggle, callouts=[{"n": 1, "at": "t"}]))
        self.assertEqual(lay["circles"][0]["cx"], 622)

    def test_heights_are_multiples_of_8_and_at_least_240(self) -> None:
        for guide in gen.load_guides(ROOT, today=TREE_TODAY):
            for value in guide["frames"]:
                height = gen.layout_frame(value)["height"]
                self.assertEqual(height % 8, 0)
                self.assertTrue(240 <= height <= 560, height)


class RenderTests(unittest.TestCase):
    def test_svg_contains_no_active_content(self) -> None:
        for guide in gen.load_guides(ROOT, today=TREE_TODAY):
            for value in guide["frames"]:
                for theme in ("light", "dark"):
                    svg = gen.render_svg(value, theme)
                    self.assertEqual(gen.svg_problems(svg), [], (guide["id"], value["id"], theme))
                    self.assertTrue(svg.startswith('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 '))
                    self.assertIn('role="img" aria-labelledby="t d"', svg)
                    self.assertIn(f'<title id="t">', svg)
                    self.assertIn("A drawing, not a screenshot", svg)
                    self.assertLessEqual(len(svg.encode("utf-8")), gen.SVG_MAX_BYTES)
        self.assertTrue(gen.svg_problems('<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>'))
        self.assertTrue(gen.svg_problems('<svg xmlns="http://www.w3.org/2000/svg"><a href="x"/></svg>'))
        self.assertTrue(gen.svg_problems('<svg xmlns="http://www.w3.org/2000/svg"><g filter="url(#x)"/></svg>'))
        self.assertTrue(gen.svg_problems('<svg xmlns="http://www.w3.org/2000/svg" onload="x"></svg>'))
        # Text that names an address is text, not a reference.
        value = frame(rows=[{"kind": "field", "id": None, "label": "URL",
                             "value": "https://my-deployment.es.example.com"}])
        self.assertEqual(gen.svg_problems(gen.render_svg(value, "light")), [])

    def test_svg_escapes_code_values(self) -> None:
        value = frame(rows=[{"kind": "code", "id": None, "lines": ['<script>alert("x") & </script>']}])
        svg = gen.render_svg(value, "dark")
        self.assertNotIn("<script>", svg)
        self.assertIn("&lt;script&gt;", svg)
        self.assertIn('xml:space="preserve"', svg)

    def test_palette_contrast_bars(self) -> None:
        self.assertEqual(gen.palette_problems(), [])
        weak = copy.deepcopy(gen.PALETTE)
        weak["light"]["muted"] = "#b0b0b0"
        problems = gen.palette_problems(weak)
        self.assertTrue(any(p.startswith("light muted on bg is ") for p in problems), problems)
        self.assertAlmostEqual(gen.contrast("#000000", "#ffffff"), 21.0, places=3)
        with mock.patch.object(gen, "PALETTE", weak):
            with self.assertRaisesRegex(gen.GuideError, "palette: light muted on bg"):
                gen.render(gen.load_guides(ROOT, today=TREE_TODAY))

    def test_refuses_size_caps(self) -> None:
        guides = gen.load_guides(ROOT, today=TREE_TODAY)
        with mock.patch.object(gen, "SVG_MAX_BYTES", 1_000):
            with self.assertRaisesRegex(gen.GuideError, "bytes, at most 1,000"):
                gen.render(guides)
        with mock.patch.object(gen, "GUIDE_IMAGES_MAX_BYTES", 5_000):
            with self.assertRaisesRegex(gen.GuideError, "its images are .* at most 5,000"):
                gen.render(guides)
        with mock.patch.object(gen, "ALL_IMAGES_MAX_BYTES", 20_000):
            with self.assertRaisesRegex(gen.GuideError, "guide images are .* at most 20,000"):
                gen.render(guides)

    def test_pages_have_one_h1_and_relative_see_links(self) -> None:
        outputs = gen.render(gen.load_guides(ROOT, today=TREE_TODAY))
        for page, path in gen.PAGE_OUTPUTS.items():
            text = outputs[path.as_posix()]
            self.assertTrue(text.startswith("---\ntitle: "))
            self.assertEqual(sum(1 for line in text.splitlines() if line.startswith("# ")), 1, page)
            self.assertIn(gen.GENERATED_COMMENT, text)
        sources = outputs["docs/sources/keys.md"]
        self.assertIn("**See also:** [Create a read-only Elasticsearch API key](#elasticsearch-read-key)", sources)
        a = check(base_guide(see=[]))
        b = dict(check(base_guide()), id="other-guide", page="sources", title="Other guide title")
        a["see"] = ["other-guide"]
        page = gen.render_page("administration", [a], {"test-guide": a, "other-guide": b})
        self.assertIn("[Other guide title](../sources/keys.md#other-guide)", page)
        self.assertIn("## Create a test key {#test-guide}", page)
        self.assertIn("*Checked on 22 December 2026 against the test documentation.*", page)

    def test_description_names_single_sign_on_only_with_a_guide_for_it(self) -> None:
        outputs = gen.render(gen.load_guides(ROOT, today=TREE_TODAY))
        administration = outputs["docs/administration/keys.md"]
        has_sso = any(t["surface"] == "sso" for g in gen.load_guides(ROOT, today=TREE_TODAY)
                      if g["status"] == "ready" for t in g["applies_to"])
        self.assertEqual("single sign-on" in administration.split("---")[1], has_sso)
        guide = check(base_guide())
        self.assertIn("description: Where to create the keys for enrichment providers, AI models and Teams alerts.",
                      gen.render_page("administration", [guide], {"test-guide": guide}))
        sso = dict(guide, applies_to=[{"surface": "sso", "id": "microsoft", "field": "client_id"}])
        self.assertIn("description: Where to create the keys for enrichment providers, AI models, Teams alerts "
                      "and single sign-on.", gen.render_page("administration", [sso], {"test-guide": sso}))

    def test_json_shapes(self) -> None:
        outputs = gen.render(gen.load_guides(ROOT, today=TREE_TODAY))
        guides = json.loads(outputs[gen.GUIDES_JSON.as_posix()])
        index = json.loads(outputs[gen.INDEX_JSON.as_posix()])
        self.assertEqual((guides["schema"], guides["generator"]), (1, "scripts/build_key_guides.py"))
        # Review KGD2-C1: each guide's title and path once, then one compact row per target.
        self.assertEqual(set(index), {"schema", "generator", "guides", "targets"})
        self.assertEqual((index["schema"], index["generator"]), (2, "scripts/build_key_guides.py"))
        ids = {g["id"] for g in guides["guides"]}
        self.assertEqual(set(index["guides"]), ids)
        for guide in guides["guides"]:
            self.assertEqual(index["guides"][guide["id"]], {"title": guide["title"], "help": guide["help"]})
            self.assertRegex(guide["help"], r"^(sources|administration)/keys/#[a-z0-9-]+$")
        for target in index["targets"]:
            self.assertEqual(len(target), 4)
            self.assertIn(target[3], ids)
        for guide in guides["guides"]:
            self.assertEqual(set(guide), {"id", "title", "verified_on", "verified_against", "warnings",
                                          "steps", "links", "help", "see"})
            for step in guide["steps"]:
                self.assertEqual(set(step), {"text", "code", "figure"})
                if step["figure"]:
                    self.assertTrue(step["figure"]["light"]["src"].startswith("assets/guides/"))
        abusech = [t for t in index["targets"] if t[3] == "abusech-auth-key"]
        self.assertEqual([t[2] for t in abusech], [None, None, None])
        self.assertTrue(outputs[gen.INDEX_JSON.as_posix()].endswith("}\n"))

    def test_intro_names_console_pictures_only_when_a_guide_has_one(self) -> None:
        outputs = gen.render(gen.load_guides(ROOT, today=TREE_TODAY))
        has_console = any(
            step["figure"] and step["figure"]["kind"] == "console"
            for guide in json.loads(outputs[gen.GUIDES_JSON.as_posix()])["guides"] for step in guide["steps"]
        )
        sentence = "Where a guide ends in this Console, its last picture shows it."
        self.assertEqual(sentence in outputs["docs/sources/keys.md"], has_console)



class LinkCheckerTests(unittest.TestCase):
    """``scripts/check_guide_links.py`` offline: what it asks, never the network."""

    def test_step_addresses_are_asked(self) -> None:
        found = {url for guide in gen.load_guides(ROOT, today=TREE_TODAY)
                 for url, _where in links.step_addresses(guide)}
        for url in ("https://virustotal.com/gui/my-apikey", "https://abuseipdb.com/account/api/keys",
                    "https://viz.greynoise.io/account/api-key", "https://platform.claude.com/keys/api-keys",
                    "https://auth.abuse.ch"):
            self.assertIn(url, found)
        # A configuration key is not an address, and an example domain is never asked.
        self.assertNotIn("https://encoding.codec", found)
        self.assertFalse(any("example." in url for url in found), found)
        guide = {"id": "g", "steps": [{"text": "Post to `soc.example.com/api` and set `auth.strategy`."}]}
        self.assertEqual(links.step_addresses(guide), [])

    def test_main_asks_links_step_addresses_and_extras_once(self) -> None:
        with tempfile.TemporaryDirectory() as raw:
            extra = Path(raw) / "extra.json"
            extra.write_text(json.dumps(["https://www.elastic.co/docs/extra", "https://auth.abuse.ch"]),
                             encoding="utf-8")
            asked: list[str] = []

            def fake(url: str) -> tuple[bool, str]:
                asked.append(url)
                return True, "HTTP 200"

            out = io.StringIO()
            with mock.patch.object(links, "check_link", side_effect=fake), contextlib.redirect_stdout(out):
                code = links.main(["--extra", str(extra)])
            self.assertEqual(code, 0)
            self.assertEqual(len(asked), len(set(asked)))
            guide_links = {link["href"] for g in gen.load_guides(ROOT, today=TREE_TODAY) for link in g["links"]}
            self.assertTrue(guide_links <= set(asked))
            self.assertIn("https://www.elastic.co/docs/extra", asked)
            self.assertIn("https://virustotal.com/gui/my-apikey", asked)
            self.assertIn("abusech-auth-key step 1, extra", out.getvalue())
            self.assertIn(f"{len(asked)} of {len(asked)} address(es) answered", out.getvalue())

    def test_extra_must_be_a_list_of_https_addresses(self) -> None:
        with tempfile.TemporaryDirectory() as raw:
            for body in ('{"a": 1}', '["http://www.elastic.co/x"]', "not json"):
                extra = Path(raw) / "extra.json"
                extra.write_text(body, encoding="utf-8")
                err = io.StringIO()
                with mock.patch.object(links, "check_link") as ask, contextlib.redirect_stderr(err):
                    self.assertEqual(links.main(["--extra", str(extra)]), 2)
                ask.assert_not_called()
                self.assertIn("check_guide_links: ", err.getvalue())


if __name__ == "__main__":
    unittest.main()
