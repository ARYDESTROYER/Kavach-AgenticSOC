#!/usr/bin/env python3
"""Focused standard-library tests for the installed documentation artifact."""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

import build_docs_bundle as bundle
import run_docs_bundle as runner


class DocumentationBundleTests(unittest.TestCase):
    def test_wrapper_resolves_npm_output_from_webui_working_directory(self) -> None:
        webui = bundle.ROOT / "webui"
        arguments = runner.normalize_arguments(
            ["--output", "public/docs", "--check-only"],
            webui,
        )
        self.assertEqual(
            arguments,
            ["--output", str(webui / "public" / "docs"), "--check-only"],
        )

    def test_documentation_version_uses_major_minor(self) -> None:
        self.assertEqual(bundle.documentation_version("0.1.1"), "0.1")
        self.assertEqual(bundle.documentation_version("12.34.56-rc.2+build.7"), "12.34")

    def test_unknown_channel_fails_safe_to_testing(self) -> None:
        self.assertEqual(bundle.release_channel({}), "Testing")
        self.assertEqual(
            bundle.release_channel({"TLSOC_RELEASE_CHANNEL": "preview"}),
            "Testing",
        )
        self.assertEqual(
            bundle.release_channel({"TLSOC_RELEASE_CHANNEL": "stable"}),
            "Stable",
        )

    def test_manifest_and_aliases_identify_installed_version(self) -> None:
        with tempfile.TemporaryDirectory() as raw_temp:
            output = Path(raw_temp)
            version_root = output / "0.1"
            (version_root / "search").mkdir(parents=True)
            (version_root / "index.html").write_text(
                '<meta name="generator" content="mkdocs-test">',
                encoding="utf-8",
            )
            (version_root / "search" / "search_index.json").write_text(
                "{}",
                encoding="utf-8",
            )

            bundle.write_bundle_metadata(
                output,
                version="0.1.1",
                docs_version="0.1",
                channel="Testing",
            )
            bundle.validate_bundle(
                output,
                version="0.1.1",
                docs_version="0.1",
                channel="Testing",
            )

            manifest = json.loads((output / "manifest.json").read_text(encoding="utf-8"))
            self.assertEqual(manifest["canonicalPath"], "/docs/0.1/")
            self.assertEqual(
                manifest["installedAliases"],
                ["/docs/", "/docs/installed/"],
            )
            self.assertIn("/docs/0.1/", (output / "index.html").read_text(encoding="utf-8"))


def _exclude_docs_entries() -> list[str]:
    """The entries of ``mkdocs.yml``'s ``exclude_docs`` block, comments dropped."""
    entries: list[str] = []
    inside = False
    for line in (bundle.ROOT / "mkdocs.yml").read_text(encoding="utf-8").splitlines():
        if line.startswith("exclude_docs:"):
            inside = True
            continue
        if inside:
            if line and not line.startswith(" "):
                break
            entry = line.strip()
            if entry and not entry.startswith("#"):
                entries.append(entry)
    return entries


def _fake_built_tree(output: Path, docs_version: str, pages: tuple[str, ...]) -> None:
    version_root = output / docs_version
    (version_root / "search").mkdir(parents=True)
    (version_root / "search" / "search_index.json").write_text("{}", encoding="utf-8")
    for page in pages:
        index = version_root / page / "index.html"
        index.parent.mkdir(parents=True, exist_ok=True)
        index.write_text('<meta name="generator" content="mkdocs-test">', encoding="utf-8")


class LegacyRedirectTests(unittest.TestCase):
    PAGES = ("", "analyst/chat/", "analyst/case-manager/", "releases/0.2.0/")

    def _bundle(self, output: Path) -> None:
        _fake_built_tree(output, "0.2", self.PAGES)
        bundle.write_bundle_metadata(output, version="0.2.0", docs_version="0.2", channel="Testing")
        written = bundle.write_legacy_redirects(output, docs_version="0.2")
        self.assertEqual(written, len(self.PAGES) * len(bundle.legacy_lines("0.2")))

    def test_the_legacy_line_is_named_and_never_the_current_line(self) -> None:
        self.assertIn("0.1", bundle.LEGACY_DOC_LINES)
        self.assertEqual(bundle.legacy_lines("0.2"), ("0.1",))
        self.assertEqual(bundle.legacy_lines("0.1"), ())

    def test_every_current_page_has_a_redirect_in_the_old_line(self) -> None:
        with tempfile.TemporaryDirectory() as raw_temp:
            output = Path(raw_temp)
            self._bundle(output)
            bundle.validate_bundle(output, version="0.2.0", docs_version="0.2", channel="Testing")

            stub = (output / "0.1" / "analyst" / "case-manager" / "index.html").read_text(
                encoding="utf-8"
            )
            self.assertIn(
                '<meta http-equiv="refresh" content="0; url=/docs/0.2/analyst/case-manager/">', stub
            )
            self.assertIn('<link rel="canonical" href="/docs/0.2/analyst/case-manager/">', stub)
            home = (output / "0.1" / "index.html").read_text(encoding="utf-8")
            self.assertIn('url=/docs/0.2/"', home)
            # The script runs before the no-script fallback.
            self.assertLess(stub.index("<script>"), stub.index('http-equiv="refresh"'))

    def test_the_anchored_stub_keeps_the_fragment(self) -> None:
        with tempfile.TemporaryDirectory() as raw_temp:
            output = Path(raw_temp)
            self._bundle(output)
            stub = (output / "0.1" / "analyst" / "chat" / "index.html").read_text(encoding="utf-8")
            match = re.search(r"<script>(.*?)</script>", stub)
            self.assertIsNotNone(match)
            script = match.group(1)
            self.assertEqual(script, 'location.replace("/docs/0.2/analyst/chat/" + location.hash)')
            node = shutil.which("node")
            if node is None:
                return
            # Run the exact script against a stand-in location: a stored citation
            # such as /docs/0.1/analyst/chat/#sources must land on #sources.
            driver = (
                "let target = null;"
                "const location = { hash: '#sources', replace(url) { target = url; } };"
                f"{script};"
                "process.stdout.write(target);"
            )
            landed = subprocess.run(
                [node, "-e", driver], check=True, capture_output=True, text=True
            ).stdout
            self.assertEqual(landed, "/docs/0.2/analyst/chat/#sources")

    def test_a_missing_or_wrong_stub_fails_the_bundle_check(self) -> None:
        with tempfile.TemporaryDirectory() as raw_temp:
            output = Path(raw_temp)
            self._bundle(output)
            (output / "0.1" / "analyst" / "chat" / "index.html").unlink()
            with self.assertRaisesRegex(RuntimeError, "anchored citation page"):
                bundle.validate_bundle(output, version="0.2.0", docs_version="0.2")
        with tempfile.TemporaryDirectory() as raw_temp:
            output = Path(raw_temp)
            self._bundle(output)
            (output / "0.1" / "releases" / "0.2.0" / "index.html").write_text(
                bundle._redirect_page("/docs/0.2/releases/0.2.0/", "x"), encoding="utf-8"
            )
            with self.assertRaisesRegex(RuntimeError, "does not redirect"):
                bundle.validate_bundle(output, version="0.2.0", docs_version="0.2")

    def test_the_curated_release_notes_never_reach_the_bundle(self) -> None:
        with tempfile.TemporaryDirectory() as raw_temp:
            output = Path(raw_temp)
            self._bundle(output)
            notes = output / "0.2" / "releases" / "notes"
            notes.mkdir(parents=True)
            (notes / "0.2.0.json").write_text('{"schema": 1}', encoding="utf-8")
            with self.assertRaisesRegex(RuntimeError, r"/docs/0\.2/releases/notes/"):
                bundle.validate_bundle(output, version="0.2.0", docs_version="0.2")

    def test_mkdocs_excludes_every_folder_the_bundle_check_refuses(self) -> None:
        """The ``exclude_docs`` block names ``releases/notes/`` and ``/guides/``, so MkDocs
        never copies the curated What's new notes or the key guide data into the Help
        Center (and so into the image)."""
        excluded = set(_exclude_docs_entries())
        self.assertTrue(excluded, "mkdocs.yml has no exclude_docs block")
        for folder in bundle.NON_BUNDLED_DOC_DIRS:
            self.assertTrue(f"{folder}/" in excluded or f"/{folder}/" in excluded, folder)
            self.assertTrue((bundle.ROOT / "docs" / folder).is_dir(), folder)

    def test_guides_exclusion_is_anchored(self) -> None:
        """Round 21 (KGD-D1): ``/guides/`` drops ``docs/guides/`` and nothing else. MkDocs
        reads ``exclude_docs`` as a gitignore spec, where ``guides/`` alone would match any
        folder named guides, ``docs/assets/guides/`` and every key guide picture with it."""
        entries = _exclude_docs_entries()
        self.assertIn("/guides/", entries)
        self.assertNotIn("guides/", entries)
        try:
            from pathspec.gitignore import GitIgnoreSpec
        except ImportError:  # pragma: no cover (the docs lane installs docs/requirements.txt)
            if os.environ.get("CI"):
                raise
            self.skipTest("pathspec is installed with docs/requirements.txt")
        spec = GitIgnoreSpec.from_lines(entries)
        self.assertTrue(spec.match_file("guides/keys/g.toml"))
        self.assertTrue(spec.match_file("releases/notes/0.2.2.json"))
        for kept in ("assets/guides/g/open-light.svg", "assets/guides/console/x.webp",
                     "sources/keys.md", "administration/keys.md"):
            self.assertFalse(spec.match_file(kept), kept)
        # The unanchored form is the trap this test guards against.
        trap = GitIgnoreSpec.from_lines(["guides/"])
        self.assertTrue(trap.match_file("assets/guides/g/open-light.svg"))

    def test_the_bundle_check_requires_every_key_guide_picture(self) -> None:
        """Round 21 (KGD-D1): the reverse of the leak check. Every file under
        ``docs/assets/guides/`` must be in the built line, and a missing one is named."""
        with tempfile.TemporaryDirectory() as raw_temp:
            root = Path(raw_temp)
            output = root / "out"
            self._bundle(output)
            docs = root / "docs"
            for name in ("assets/guides/g/open-light.svg", "assets/guides/console/x.webp"):
                (docs / name).parent.mkdir(parents=True, exist_ok=True)
                (docs / name).write_text("x", encoding="utf-8")
            with self.assertRaisesRegex(RuntimeError, r"/docs/0\.2/assets/guides/console/x\.webp"):
                bundle.validate_bundle(output, version="0.2.0", docs_version="0.2", docs_source=docs)
            built = output / "0.2" / "assets" / "guides"
            shutil.copytree(docs / "assets" / "guides", built)
            bundle.validate_bundle(output, version="0.2.0", docs_version="0.2", docs_source=docs)
            (built / "g" / "open-light.svg").unlink()
            self.assertEqual(
                bundle.missing_required_assets(output / "0.2", docs),
                ["/docs/0.2/assets/guides/g/open-light.svg"],
            )

    def test_the_repository_ships_its_key_guide_pictures(self) -> None:
        """The real tree has key guide pictures, so the check is never vacuous."""
        self.assertIn("assets/guides", bundle.REQUIRED_DOC_ASSET_DIRS)
        pictures = list((bundle.DOCS_SOURCE / "assets" / "guides").rglob("*.svg"))
        self.assertTrue(pictures, "docs/assets/guides holds no drawing")

    def test_the_target_can_never_close_the_script(self) -> None:
        script = bundle._fragment_script("/docs/0.2/</script><b>/")
        self.assertTrue(script.startswith("<script>") and script.endswith("</script>"))
        self.assertNotIn("<", script[len("<script>") : -len("</script>")])



def _material_config(version: object) -> str:
    config = {"base": ".", "features": [], "version": version}
    return (
        '<meta name="generator" content="mkdocs-test">'
        f'<script id="__config" type="application/json">{json.dumps(config)}</script>'
    )


class VersionListTests(unittest.TestCase):
    """The bundled Help Center never asks for /docs/versions.json (WP16)."""

    def test_the_bundled_build_sets_no_version_provider(self) -> None:
        source = (bundle.ROOT / "scripts" / "build_docs_bundle.py").read_text(encoding="utf-8")
        self.assertIn('"TLSOC_DOCS_VERSION_PROVIDER": ""', source)
        config = (bundle.ROOT / "mkdocs.yml").read_text(encoding="utf-8")
        # The published site keeps Mike: the variable is unset there.
        self.assertIn("provider: !ENV [TLSOC_DOCS_VERSION_PROVIDER, mike]", config)

    def test_the_provider_is_read_from_the_page_configuration(self) -> None:
        mike = {"provider": "mike", "default": "stable", "alias": True}
        self.assertEqual(bundle.version_provider(_material_config(mike)), "mike")
        self.assertEqual(bundle.version_provider(_material_config({"provider": None})), "")
        self.assertEqual(bundle.version_provider(_material_config(None)), "")
        self.assertEqual(bundle.version_provider('<meta name="generator" content="mkdocs-test">'), "")

    def test_a_landing_page_that_asks_for_a_version_list_fails_the_check(self) -> None:
        with tempfile.TemporaryDirectory() as raw_temp:
            output = Path(raw_temp)
            _fake_built_tree(output, "0.2", ("",))
            bundle.write_bundle_metadata(output, version="0.2.0", docs_version="0.2", channel="Testing")
            bundle.write_legacy_redirects(output, docs_version="0.2")
            bundle.validate_bundle(output, version="0.2.0", docs_version="0.2", channel="Testing")
            (output / "0.2" / "index.html").write_text(
                _material_config({"provider": "mike", "default": "stable", "alias": True}),
                encoding="utf-8",
            )
            with self.assertRaisesRegex(RuntimeError, "versions.json"):
                bundle.validate_bundle(output, version="0.2.0", docs_version="0.2", channel="Testing")


if __name__ == "__main__":
    unittest.main()
