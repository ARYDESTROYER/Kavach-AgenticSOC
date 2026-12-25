"""Round 20 REL: the documentation screenshot pipeline's offline consistency (REL-D22).

Acceptance 1 to 9, 22, 23 and 25 of ``docs/research/2026-12-round20/rel/SPEC.md``. The
pipeline itself (``scripts/screenshots/``) needs a browser and two servers and never runs
in CI; these tests read its manifest, its static step table, every reference to an image
and every committed image's WebP header, and exercise its pure helpers, the read-only
Elasticsearch stand-in and the host shim. They never run Node or import Playwright.
"""

from __future__ import annotations

import asyncio
import importlib.util
import inspect
import json
import re
import shutil
import socket
import ssl
import subprocess
import sys
import threading
import urllib.request
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
SHOTS = ROOT / "scripts" / "screenshots"
RUN_REPORT = ROOT / "docs" / "research" / "2026-12-round20" / "rel" / "acceptance" / "screenshots-run.json"
RETIRED = (
    "install-04-setup-sources.webp",
    "install-04b-source-index-pattern.webp",
    "install-04c-source-save.webp",
    "install-04d-source-saved.webp",
)


def _load(name: str, path: Path):
    spec = importlib.util.spec_from_file_location(name, path)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


take = _load("rel_shots_take", SHOTS / "take.py")
MANIFEST = take.load_json(SHOTS / "manifest.json")
STEPS = take.load_json(SHOTS / "steps.json")
TARGETS = MANIFEST["targets"]


# --------------------------------------------------------------------------- #
# Acceptance 1, 2, 6: the manifest, the step table and every reference
# --------------------------------------------------------------------------- #
def test_check_only_passes_the_manifest_and_step_table() -> None:
    assert take.validate(MANIFEST, STEPS, ROOT, outputs_exist=True) == []
    assert len(TARGETS) == 89


def test_capture_defines_exactly_the_steps_the_table_declares() -> None:
    """REL-D34: ``capture.mjs`` refuses to start when they differ; read here without Node."""
    source = (SHOTS / "capture.mjs").read_text(encoding="utf-8")
    defined = set(re.findall(r"^\s*async '([a-z]+\.[a-z0-9-]+)'\(s\)", source, re.MULTILINE))
    declared = {step["name"] for step in STEPS["steps"]}
    assert defined == declared


def test_the_validator_refuses_what_it_should() -> None:
    broken = json.loads(json.dumps(MANIFEST))
    broken["targets"][1]["id"] = broken["targets"][0]["id"]
    broken["targets"][2]["step"] = "fresh.no-such-step"
    broken["targets"][3]["annotate"] = [{"n": 1, "target": "not-declared"}]
    broken["targets"][4]["out"] = "docs/assets/other/x.webp"
    errors = take.validate(broken, STEPS, ROOT, outputs_exist=False)
    assert any("listed twice" in e for e in errors)
    assert any("fresh.no-such-step" in e for e in errors)
    assert any("not-declared" in e for e in errors)
    assert any("outside the screenshot folders" in e for e in errors)
    steps = json.loads(json.dumps(STEPS))
    steps["steps"][1]["after"] = "demo.sign-in"
    assert any("another scene" in e for e in take.validate(MANIFEST, steps, ROOT, outputs_exist=False))


def test_the_validator_takes_a_canvas_reason_and_refuses_an_empty_one() -> None:
    with_reason = json.loads(json.dumps(MANIFEST))
    with_reason["targets"][0]["canvas"] = "The chart is drawn on a canvas of synthetic counts."
    assert take.validate(with_reason, STEPS, ROOT, outputs_exist=False) == []
    empty = json.loads(json.dumps(MANIFEST))
    empty["targets"][0]["canvas"] = "  "
    assert any("canvas field without its reason" in e for e in take.validate(empty, STEPS, ROOT, outputs_exist=False))


def test_the_validator_bounds_a_desktop_width_and_a_crop_top() -> None:
    """Round 20: a desktop target may narrow its viewport (1024 to 1440) so a featured crop
    holds one column, and a crop may keep 0 to 64 px above its element; a phone target
    declares neither width nor height."""
    first_desktop = next(i for i, t in enumerate(MANIFEST["targets"]) if t["viewport"] == "desktop")
    first_phone = next((i for i, t in enumerate(MANIFEST["targets"]) if t["viewport"] == "phone"), None)
    narrow = json.loads(json.dumps(MANIFEST))
    narrow["targets"][first_desktop]["width"] = 1280
    assert take.validate(narrow, STEPS, ROOT, outputs_exist=False) == []
    assert take.expected_size(narrow["targets"][first_desktop]) in (None, (1280 * take.SCALE, int(narrow["targets"][first_desktop].get("height", 900)) * take.SCALE))
    for width in (1000, 1500, "1280"):
        wide = json.loads(json.dumps(MANIFEST))
        wide["targets"][first_desktop]["width"] = width
        assert any("width outside" in e for e in take.validate(wide, STEPS, ROOT, outputs_exist=False))
    if first_phone is not None:
        phone = json.loads(json.dumps(MANIFEST))
        phone["targets"][first_phone]["width"] = 1280
        assert any("phone target" in e for e in take.validate(phone, STEPS, ROOT, outputs_exist=False))
    assert take._crop_ok({"selector": "main", "box": [752, 470], "top": 8})
    assert take._crop_ok({"selector": "main", "box": [736, 460], "top": 0})
    assert not take._crop_ok({"selector": "main", "box": [752, 470], "top": 65})
    assert not take._crop_ok({"selector": "main", "box": [752, 470], "top": -1})
    assert not take._crop_ok({"selector": "main", "box": [752, 470], "top": "8"})


def test_a_fit_crop_names_its_column_and_the_key_guide_crops_use_one() -> None:
    """Round 21 (KGD review KX-1): ``fit`` names the column the capture draws at most the
    box's width, so a wide form wraps inside the frame; only a boxed crop may carry it, and
    every key guide crop does."""
    assert take._crop_ok({"selector": "main", "box": [608, 380], "top": 16, "fit": "main"})
    assert not take._crop_ok({"selector": "main", "box": [608, 380], "fit": ""})
    assert not take._crop_ok({"selector": "main", "box": [608, 380], "fit": 576})
    assert not take._crop_ok({"selector": "main", "fit": "main"})
    guides = [t for t in MANIFEST["targets"] if t["out"].startswith("docs/assets/guides/console/")]
    assert guides
    assert all(isinstance(t["crop"].get("fit"), str) and t["crop"]["fit"] for t in guides)


def test_predecessors_and_dependants_follow_the_step_table() -> None:
    assert take.predecessors(STEPS, "fresh.test")[-2:] == ["fresh.choose-connector", "fresh.connect"]
    assert take.predecessors(STEPS, "fresh.create-admin") == []
    assert "fresh.sign-in-code" in take.dependants(STEPS, "fresh.connect")
    assert take.dependants(STEPS, "demo.audit") == set()


def test_every_referenced_image_is_a_target_and_used_by_matches() -> None:
    assert take.reference_problems(MANIFEST, ROOT) == []


def test_the_retired_images_are_gone_and_unreferenced() -> None:
    folder = ROOT / "docs" / "assets" / "screenshots"
    texts = [p.read_text(encoding="utf-8") for p in take.reference_files(ROOT)]
    texts.append((ROOT / "mkdocs.yml").read_text(encoding="utf-8"))
    for name in RETIRED:
        assert not (folder / name).exists(), name
        assert not any(name in text for text in texts), name


# --------------------------------------------------------------------------- #
# Acceptance 3: every image's header
# --------------------------------------------------------------------------- #
@pytest.mark.parametrize("target", TARGETS, ids=[t["id"] for t in TARGETS])
def test_every_image_is_webp_within_the_limits(target: dict) -> None:
    data = (ROOT / target["out"]).read_bytes()
    assert data[:4] == b"RIFF" and data[8:12] == b"WEBP"
    size = take.webp_size(data)
    assert take.size_problems(target, size, len(data)) == []


def test_pairs_have_equal_sizes() -> None:
    by_id = {t["id"]: t for t in TARGETS}
    for target in TARGETS:
        if target.get("pair"):
            mine = take.webp_size((ROOT / target["out"]).read_bytes())
            theirs = take.webp_size((ROOT / by_id[target["pair"]]["out"]).read_bytes())
            assert mine == theirs, target["id"]


# --------------------------------------------------------------------------- #
# Acceptance 4 and 25: the Help Center bundle
# --------------------------------------------------------------------------- #
def _excluded() -> set[str]:
    text = (ROOT / "mkdocs.yml").read_text(encoding="utf-8")
    block = text.split("exclude_docs: |", 1)[1].split("\n\n", 1)[0]
    lines = [line.strip() for line in block.splitlines()[1:]]
    return {f"docs/{line}" for line in lines if line.startswith("assets/")}


def test_readme_and_install_only_images_are_kept_out_of_the_help_center() -> None:
    excluded = _excluded()
    for target in TARGETS:
        pages = set(target["used_by"]) - {"README.md", "INSTALL.md"}
        if pages:
            assert target["out"] not in excluded, f"{target['id']} is used by {sorted(pages)}"
        else:
            assert target["out"] in excluded, f"{target['id']} is used only by README.md or INSTALL.md"
    outs = {t["out"] for t in TARGETS}
    for path in excluded:
        if path.startswith(take.OUT_PREFIXES):
            assert path in outs, f"{path} is excluded but is no manifest target"


# --------------------------------------------------------------------------- #
# Acceptance 5: alt texts
# --------------------------------------------------------------------------- #
VERSION = (ROOT / "VERSION").read_text(encoding="utf-8").strip()
STALE_VERSION_RE = re.compile(r"v?0\.\d+\.\d+")


def test_every_alt_text_of_a_manifest_image_describes_it() -> None:
    found = take.alt_texts(ROOT)
    for target in TARGETS:
        texts = found.get(target["out"]) or []
        assert any(kind == "alt" for _where, kind, _text in texts), f"{target['id']} has no alt text"
        for where, kind, text in texts:
            if kind == "alt":
                assert len(text) >= 40, (target["id"], where, text)
                assert not re.match(r"(image|picture|photo|screenshot) of", text, re.IGNORECASE), (target["id"], where)
            for match in STALE_VERSION_RE.finditer(text):
                window = text[max(0, match.start() - 40): match.end() + 40].lower()
                if any(word in window for word in ("badge", "header", "describes")):
                    assert match.group(0).lstrip("v") == VERSION, (target["id"], where, text)


# --------------------------------------------------------------------------- #
# Acceptance 7: the stand-in
# --------------------------------------------------------------------------- #
@pytest.fixture(scope="module")
def stub_tls(tmp_path_factory):
    if not shutil.which("openssl"):
        pytest.skip("OpenSSL is not installed")
    return take.make_tls(tmp_path_factory.mktemp("stub-tls"))


@pytest.fixture(scope="module")
def stub(stub_tls):
    es_stub = _load("rel_shots_es_stub", SHOTS / "es_stub.py")
    server, corpus = es_stub.serve(0, cert=str(stub_tls["cert"]), key=str(stub_tls["key"]))
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    yield {"port": server.server_address[1], "corpus": corpus, "module": es_stub, "ca": stub_tls["ca"]}
    server.shutdown()
    server.server_close()
    corpus.close()


def test_the_stand_in_renames_the_demo_indices(stub) -> None:
    rename = stub["module"].renamed_index
    assert rename("logs-demo-ecs-alerts-2026.12.16", "all-logs-") == "all-logs-alerts-2026.12.16"
    assert rename("logs-demo-ecs-events-2026.12.16", "all-logs-") == "all-logs-events-2026.12.16"
    assert rename("logs-demo-ecs-2026.12.16", "all-logs-") == "all-logs-events-2026.12.16"
    assert all(i.startswith("all-logs-") for i in stub["corpus"].indices)


def test_the_stand_in_answers_the_real_client_over_tls(stub) -> None:
    from elasticsearch import AsyncElasticsearch, AuthorizationException

    async def walk() -> dict:
        client = AsyncElasticsearch(
            f"https://127.0.0.1:{stub['port']}", ca_certs=str(stub["ca"]), ssl_assert_hostname=False,
            api_key="ZG9jczpjYXB0dXJl",
        )
        try:
            out: dict = {}
            with pytest.raises(AuthorizationException):
                await client.info()  # a read-only key has no cluster monitor
            who = await client.security.authenticate()
            out["user"] = who.body["username"]
            out["headers"] = dict(who.meta.headers)
            privileges = await client.security.has_privileges(
                cluster=["monitor"], index=[{"names": ["all-logs-*"], "privileges": ["read", "write"]}],
            )
            out["privileges"] = privileges.body
            resolved = await client.indices.resolve_index(name="all-logs-*")
            out["indices"] = [i["name"] for i in resolved.body["indices"]]
            caps = await client.field_caps(index="all-logs-*", fields="*")
            out["fields"] = caps.body["fields"]
            found = await client.search(index="all-logs-*", size=0, aggs={"kind": {"terms": {"field": "event.kind"}}})
            out["kinds"] = {b["key"] for b in found.body["aggregations"]["kind"]["buckets"]}
            pit = await client.open_point_in_time(index="all-logs-*", keep_alive="1m")
            paged = await client.search(pit={"id": pit.body["id"], "keep_alive": "1m"}, size=3)
            out["pit_hits"] = len(paged.body["hits"]["hits"])
            await client.close_point_in_time(id=pit.body["id"])
            return out
        finally:
            await client.close()

    out = asyncio.run(walk())
    assert out["user"] == "agentic-soc-read"
    assert {k.lower(): v for k, v in out["headers"].items()}["x-elastic-product"] == "Elasticsearch"
    assert out["privileges"]["cluster"].get("monitor") is False
    index_rights = out["privileges"]["index"]["all-logs-*"]
    assert index_rights["read"] is True and index_rights["write"] is False
    assert out["indices"] and all(name.startswith("all-logs-") for name in out["indices"])
    assert "@timestamp" in out["fields"] and out["fields"]["@timestamp"].get("date")
    assert {"alert", "event"} <= out["kinds"]
    assert out["pit_hits"] == 3


def test_pause_holds_a_search_but_not_the_control_path(stub) -> None:
    context = ssl.create_default_context(cafile=str(stub["ca"]))
    context.check_hostname = False
    base = f"https://127.0.0.1:{stub['port']}"
    opener = urllib.request.build_opener(urllib.request.HTTPSHandler(context=context), urllib.request.ProxyHandler({}))

    def call(path: str, method: str = "GET", body: dict | None = None) -> int:
        data = json.dumps(body).encode() if body is not None else None
        request = urllib.request.Request(base + path, data=data, method=method,
                                         headers={"content-type": "application/json"})
        try:
            with opener.open(request, timeout=30) as response:
                return response.status
        except urllib.error.HTTPError as exc:
            return exc.code

    assert call("/_stub/pause", "POST", {}) == 200
    done = threading.Event()
    thread = threading.Thread(target=lambda: (call("/all-logs-*/_search", "POST", {"size": 0}), done.set()), daemon=True)
    thread.start()
    assert not done.wait(1.0), "a paused search answered"
    assert call("/_security/_authenticate") == 200
    assert call("/") == 403  # the root needs cluster monitor; it still answers while paused
    assert call("/_stub/resume", "POST", {}) == 200
    assert done.wait(10.0), "resume did not release the search"


# --------------------------------------------------------------------------- #
# Acceptance 8: the host shim
# --------------------------------------------------------------------------- #
def test_the_shim_patches_nothing_unless_loaded_as_sitecustomize() -> None:
    before = (socket.getaddrinfo, socket.socket.connect, socket.socket.connect_ex)
    _load("rel_shots_shim_import_only", SHOTS / "hosts_shim" / "sitecustomize.py")
    assert (socket.getaddrinfo, socket.socket.connect, socket.socket.connect_ex) == before


@pytest.mark.allow_network  # numeric look-ups and loopback connects only; nothing leaves the machine
def test_the_shim_remaps_one_name_and_one_address_only() -> None:
    shim = _load("rel_shots_shim", SHOTS / "hosts_shim" / "sitecustomize.py")
    originals = (socket.getaddrinfo, socket.socket.connect, socket.socket.connect_ex)
    listener = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    listener.bind(("127.0.0.1", 0))
    listener.listen(4)
    port = listener.getsockname()[1]
    try:
        shim.install(f"elasticsearch:9200=172.18.0.4>127.0.0.1:{port}")
        answer = socket.getaddrinfo("elasticsearch", 9200, type=socket.SOCK_STREAM)
        assert {entry[4][0] for entry in answer} == {"172.18.0.4"}
        assert {entry[4][1] for entry in answer} == {9200}
        other = socket.getaddrinfo("127.0.0.1", 9200, type=socket.SOCK_STREAM)
        assert {entry[4][0] for entry in other} == {"127.0.0.1"}
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as client:
            client.settimeout(5)
            client.connect(("172.18.0.4", 9200))
            accepted, _ = listener.accept()
            accepted.close()
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as client:
            client.settimeout(5)
            assert client.connect_ex(("172.18.0.4", 9200)) == 0
            accepted, _ = listener.accept()
            accepted.close()
        assert shim._mapped(("172.18.0.4", 9201)) == ("172.18.0.4", 9201)
        assert shim._mapped(("10.0.0.1", 9200)) == ("10.0.0.1", 9200)
    finally:
        shim.uninstall()
        listener.close()
    assert (socket.getaddrinfo, socket.socket.connect, socket.socket.connect_ex) == originals


# --------------------------------------------------------------------------- #
# Acceptance 9: take.py's pure helpers
# --------------------------------------------------------------------------- #
def test_the_environment_allowlist_drops_keys_and_proxies() -> None:
    caller = {
        "PATH": "/bin", "HOME": "/home/x", "AWS_SECRET_ACCESS_KEY": "s", "AWS_REGION": "r",
        "HTTPS_PROXY": "http://proxy", "http_proxy": "http://proxy", "OPENAI_API_KEY": "k",
        "ANTHROPIC_API_KEY": "k", "PLAYWRIGHT_BROWSERS_PATH": "/opt/browsers", "TLSOC_ES_API_KEY": "x",
    }
    env = take.child_env(caller, {"AUTH_ENABLED": "true"})
    assert env == {"PATH": "/bin", "HOME": "/home/x", "PLAYWRIGHT_BROWSERS_PATH": "/opt/browsers",
                   "LANG": "C.UTF-8", "TZ": "UTC", "AUTH_ENABLED": "true"}
    caller.pop("PLAYWRIGHT_BROWSERS_PATH")
    assert "PLAYWRIGHT_BROWSERS_PATH" not in take.child_env(caller)


def test_the_fresh_backend_has_no_cache_server(monkeypatch: pytest.MonkeyPatch) -> None:
    """HEALTH HX-11 in the fresh scene: the backend's default cache address names the Compose
    service ``redis``, which the scene does not run, so its Health figure (``health-degraded``)
    would read a cache server that is not answering. The scene's backend gets an empty address,
    whatever the caller has set, and the backend reads it as no cache server."""
    from app.cache import Cache
    from app.config import Secrets

    caller = {"PATH": "/bin", "HOME": "/home/x", "REDIS_URL": "redis://cache.example.internal:6379/0",
              "redis_url": "redis://cache.example.internal:6379/1", "TLSOC_REDIS_URL": "redis://cache.example.internal:6379/2"}
    env = take.fresh_backend_env(caller, jwt="j" * 64, stamp={"TLSOC_VERSION": "0.2.1"}, stub_port=40001)
    assert env["REDIS_URL"] == ""
    assert not {key for key in env if key.lower().endswith("redis_url") and key != "REDIS_URL"}
    assert {key: env[key] for key in ("AUTH_ENABLED", "AUTH_SEED_ADMIN", "AUTH_JWT_SECRET", "TLSOC_VERSION")} == {
        "AUTH_ENABLED": "true", "AUTH_SEED_ADMIN": "false", "AUTH_JWT_SECRET": "j" * 64, "TLSOC_VERSION": "0.2.1"}
    assert env["AGENTIC_SOC_SHOT_HOSTS"] == "elasticsearch:9200=172.18.0.4>127.0.0.1:40001"
    # The scene starts its backend with exactly this environment.
    assert "env=fresh_backend_env(os.environ" in inspect.getsource(take.Run.scene_fresh)

    monkeypatch.delenv("redis_url", raising=False)
    monkeypatch.setenv("REDIS_URL", env["REDIS_URL"])
    secrets = Secrets(_env_file=None)
    assert secrets.redis_url == ""
    status = Cache(secrets.redis_url).status()
    assert status["configured"] is False
    assert status["backend"] == "memory"


def test_the_preflight_refuses_a_backend_env_file(tmp_path: Path) -> None:
    (tmp_path / "backend").mkdir()
    (tmp_path / "backend" / ".env").write_text("OPENAI_API_KEY=x\n", encoding="utf-8")
    problems = take.preflight(tmp_path, ("fresh",))
    assert any("backend/.env" in p for p in problems)


def test_the_quality_ladder_stops_at_the_first_fit() -> None:
    sizes = {86: 300_000, 80: 260_000, 74: 240_000, 68: 200_000, 62: 150_000}
    tried: list[int] = []

    def encode(q: int) -> int:
        tried.append(q)
        return sizes[q]

    assert take.quality_ladder(encode) == (74, 240_000)
    assert tried == [86, 80, 74]
    assert take.quality_ladder(lambda _q: 999_999) is None


def test_the_luminance_reading_and_theme_check() -> None:
    assert take.parse_luminance("0.9562\n") == pytest.approx(0.9562)
    with pytest.raises(ValueError):
        take.parse_luminance("1.5")
    assert take.luminance_problems("light", 0.95) == []
    assert take.luminance_problems("light", 0.3)
    assert take.luminance_problems("dark", 0.1) == []
    assert take.luminance_problems("dark", 0.8)


FORBID = ["127.0.0.1", "localhost", "::1", "18651", "Doc-s3cret-pass", "/repo/path", "/home/u", "vm", "operator"]


@pytest.mark.parametrize("where", ["text", "input", "placeholder", "svg"])
@pytest.mark.parametrize("needle", ["127.0.0.1", "localhost", "18651", "Doc-s3cret-pass", "/repo/path", "/home/u", "vm", "operator"])
def test_the_privacy_scan_finds_every_forbidden_string(where: str, needle: str) -> None:
    shown = f"seen {needle} here"
    snapshot = {"text": "", "inputs": [], "attrs": [], "svg": []}
    if where == "text":
        snapshot["text"] = shown
    elif where == "input":
        snapshot["inputs"] = [{"type": "text", "value": shown}]
    elif where == "placeholder":
        snapshot["attrs"] = [shown]
    else:
        snapshot["svg"] = [shown]
    assert take.privacy_hits(snapshot, FORBID) == [needle]


def test_the_privacy_scan_skips_masked_passwords_and_honours_allow() -> None:
    masked = {"text": "", "inputs": [{"type": "password", "value": "Doc-s3cret-pass"}], "attrs": [], "svg": []}
    assert take.privacy_hits(masked, FORBID) == []
    revealed = {"text": "", "inputs": [{"type": "text", "value": "Doc-s3cret-pass"}], "attrs": [], "svg": []}
    assert take.privacy_hits(revealed, FORBID) == ["Doc-s3cret-pass"]
    help_text = {"text": "Run the model at http://localhost:11434/v1", "inputs": [], "attrs": [], "svg": []}
    assert take.privacy_hits(help_text, FORBID) == ["localhost"]
    assert take.privacy_hits(help_text, FORBID, allow=["http://localhost:11434/v1"]) == []
    # A short host name matches as a word only, never inside one.
    assert take.privacy_hits({"text": "environment, vmware"}, FORBID) == []
    assert take.privacy_hits({"text": "host vm answered"}, FORBID) == ["vm"]


def test_a_canvas_in_the_captured_area_needs_its_reason() -> None:
    """REL-D29: canvas pixels cannot be scanned, so a captured canvas needs a reason."""
    assert take.canvas_problems({"id": "a"}, {"canvas": 0}) == []
    assert take.canvas_problems({"id": "a"}, {}) == []
    assert "canvas" in take.canvas_problems({"id": "a"}, {"canvas": 2})[0]
    assert take.canvas_problems({"id": "a", "canvas": "A synthetic chart."}, {"canvas": 2}) == []
    source = (SHOTS / "capture.mjs").read_text(encoding="utf-8")
    assert "snapshot.canvas = boxesInside(" in source


def test_a_common_user_name_is_matched_only_in_a_path_or_an_account(monkeypatch: pytest.MonkeyPatch) -> None:
    """REL1-M5: a scan that matched ``root`` or ``user`` as a word failed ordinary copy
    ("Square-root scale", "'user.name' is set"); a common name is matched in context only."""
    assert take.user_name_needles("root") == ["/root", "\\root", "~root", "root@", "@root"]
    assert take.user_name_needles("kavachdev") == ["kavachdev"]
    assert take.user_name_needles("ana") == ["/ana", "\\ana", "~ana", "ana@", "@ana"]
    assert take.user_name_needles("") == []
    for name, ordinary, leaks in (
        ("root", "Square-root scale on the noise chart", ["ssh root@db", "/home/x/root/a.txt", "C:\\root\\a"]),
        ("user", "'user.name' is set on 64% of events", ["~user/.ssh", "user@vm", "/home/user/repo"]),
        ("admin", "soc-admin signed in", ["admin@host"]),
    ):
        needles = take.user_name_needles(name)
        assert take.privacy_hits({"text": ordinary}, needles) == [], (name, ordinary)
        for text in leaks:
            assert take.privacy_hits({"text": text}, needles), (name, text)
    distinctive = take.user_name_needles("kavachdev")
    assert take.privacy_hits({"text": "signed in as kavachdev today"}, distinctive) == ["kavachdev"]
    monkeypatch.setattr(take.getpass, "getuser", lambda: "root")
    items = take.forbidden_strings(ports=(18651,), temp_dir="/tmp/x-shots")
    assert "root" not in items and "root@" in items
    assert take.forbidden_kind("root@") == "the user name"


def test_the_manifest_needs_no_allow_entry_for_the_user_name() -> None:
    for target in TARGETS:
        for entry in target.get("allow") or []:
            assert "user name" not in str(entry.get("reason")), target["id"]


def test_a_set_port_range_is_never_left(monkeypatch: pytest.MonkeyPatch) -> None:
    """REL1-DOC-09: a range set for the run is used alone; with no free port the run stops."""
    with pytest.raises(take.SetupError):
        take.free_port([])
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as busy:
        busy.bind(("127.0.0.1", 0))
        busy.listen(1)
        port = busy.getsockname()[1]
        with pytest.raises(take.SetupError, match="range"):
            take.free_port([port], wait_s=0)
    monkeypatch.setenv("SHOTS_BACKEND_PORTS", "18657")
    assert take.port_range("BACKEND") == [18657]
    monkeypatch.delenv("SHOTS_STUB_PORTS", raising=False)
    assert take.port_range("STUB") is None
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as spare:
        spare.bind(("127.0.0.1", 0))
        free = spare.getsockname()[1]
    assert take.free_port([free], wait_s=0) == free
    source = (SHOTS / "take.py").read_text(encoding="utf-8")
    assert 'stub_port = free_port(port_range("STUB"))' in source
    assert "or None)" not in source


def test_the_report_is_scrubbed_of_every_scene_strings(tmp_path: Path) -> None:
    """REL1-M1: the Demo scene used to replace the fresh scene's forbidden list, so a fresh
    failure's port or password reached the report; the report scrubs the union."""
    import argparse

    run = take.Run(args=argparse.Namespace(only=None), manifest={"targets": []}, steps={"steps": []}, work=tmp_path)
    run.use_forbidden(["127.0.0.1", "41234", "Doc-fresh-pass"])
    run.scene_facts["fresh"] = {"error": "page.goto: net::ERR at http://127.0.0.1:41234/ with Doc-fresh-pass"}
    run.results.append({"id": "install-01-create-admin", "status": "failed",
                        "reasons": ["The step failed: page.goto at http://127.0.0.1:41234/"]})
    run.use_forbidden(["127.0.0.1", "18657", "15657"])
    assert run.forbidden == ["127.0.0.1", "18657", "15657"]
    report = tmp_path / "report.json"
    take.write_report(run, str(report), started=0.0)
    text = report.read_text(encoding="utf-8")
    for leak in ("41234", "Doc-fresh-pass", "127.0.0.1"):
        assert leak not in text
    assert "<redacted>" in text


def test_the_forbidden_list_names_the_run_and_the_machine(tmp_path: Path) -> None:
    items = take.forbidden_strings(ports=(18651, 15651), temp_dir=str(tmp_path), secrets_used=["Pw-1"])
    for expected in ("127.0.0.1", "localhost", "::1", "18651", "15651", str(tmp_path), str(take.ROOT),
                     socket.gethostname(), "Pw-1"):
        assert expected in items


def test_the_fit_check_fails_a_box_outside_or_covered() -> None:
    inside = {"n": 1, "target": "a", "box": {"x": 10, "y": 10, "width": 100, "height": 40}, "hits": [True] * 5}
    assert take.fit_problems([inside], (1440, 900)) == []
    outside = dict(inside, box={"x": 10, "y": 880, "width": 100, "height": 51})
    assert "not wholly inside" in take.fit_problems([outside], (1440, 900))[0]
    covered = dict(inside, hits=[True, True, True, False, False])
    assert "covered" in take.fit_problems([covered], (1440, 900))[0]
    missing = dict(inside, box=None)
    assert "not found" in take.fit_problems([missing], (1440, 900))[0]


def test_the_crop_check_keeps_text_at_eleven_pixels_in_the_dialog() -> None:
    target = {"crop": {"selector": "main", "box": [752, 470]}}
    assert take.rendered_text_px(752) >= 11
    assert take.rendered_text_px(900) < 11
    assert take.crop_problems(target, (752.0, 470.0)) == []
    assert take.crop_problems(target, (900.0, 562.5))
    assert take.crop_problems(target, None)
    assert take.crop_problems({"crop": None}, None) == []


def test_the_report_path_stays_out_of_the_repository_or_in_research(tmp_path: Path) -> None:
    assert take.report_path_allowed(tmp_path / "report.json")
    assert take.report_path_allowed(take.ROOT / "docs" / "research" / "x" / "r.json")
    assert not take.report_path_allowed(take.ROOT / "docs" / "assets" / "r.json")
    assert take.scrub({"a": ["at 127.0.0.1 now"]}, ["127.0.0.1"]) == {"a": ["at <redacted> now"]}


# --------------------------------------------------------------------------- #
# Acceptance 22: INSTALL's figure numbers
# --------------------------------------------------------------------------- #
CAPTION_RE = re.compile(r"^\s*\*Figure (\d+)\.", re.MULTILINE)


@pytest.mark.parametrize("page", ["INSTALL.md"])
def test_figure_numbers_are_consecutive_and_every_reference_resolves(page: str) -> None:
    text = (ROOT / page).read_text(encoding="utf-8")
    captions = [int(n) for n in CAPTION_RE.findall(text)]
    assert captions == list(range(1, len(captions) + 1))
    body = CAPTION_RE.sub("", text)
    for match in re.finditer(r"\b[Ff]igures? (\d+)(?: (?:to|and) (\d+))?", body):
        for number in filter(None, match.groups()):
            assert 1 <= int(number) <= len(captions), match.group(0)


# --------------------------------------------------------------------------- #
# Acceptance 23: annotated targets in the committed run report
# --------------------------------------------------------------------------- #
def test_every_annotated_target_passed_the_fit_check_at_its_height() -> None:
    report = json.loads(RUN_REPORT.read_text(encoding="utf-8"))
    results = {r["id"]: r for r in report["targets"]}
    committed_scene = {"fresh"} | {t["scene"] for t in TARGETS if t["id"] == "help-center"}
    for target in TARGETS:
        if not target.get("annotate") or target["scene"] not in committed_scene:
            continue
        result = results.get(target["id"])
        assert result is not None, target["id"]
        assert result["status"] in ("written", "unchanged"), (target["id"], result.get("reasons"))
        assert result.get("height", 900) == target.get("height", 900), target["id"]
        assert result.get("callouts") == len(target["annotate"]), target["id"]


def test_the_run_report_holds_no_local_value() -> None:
    text = RUN_REPORT.read_text(encoding="utf-8")
    for needle in ("127.0.0.1", "localhost", str(ROOT), "/tmp/"):
        assert needle not in text
    report = json.loads(text)
    checks = report["scenes"]["fresh"]["facts"]["fresh.test"]["checks"]
    assert len(checks) == 21
    by_id = {c["id"]: c for c in checks}
    assert "resolves to 172.18.0.4; port 9200." in by_id["C1"]["text"]
    assert by_id["C2"]["status"] == "pass" and "Example internal CA (documentation)" in by_id["C2"]["text"]
    assert not any(c["status"] == "fail" for c in checks)
    runtime = report["scenes"]["fresh"]["facts"]["fresh.ai-runtime"]
    assert runtime["ai_runtime_ready"] is False
    assert not any(runtime["provider_keys"].values())


def test_the_pipeline_scripts_pass_the_fatal_static_checks() -> None:
    ruff = shutil.which("ruff")
    if ruff is None:
        pytest.skip("ruff is not installed here; CI runs it over scripts/")
    result = subprocess.run([ruff, "check", str(SHOTS), "--select", "E9,F63,F7,F82"], capture_output=True, text=True)
    assert result.returncode == 0, result.stdout
