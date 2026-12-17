"""Round 20 (REL part 2a, HEALTH HX-11): the laptop Demo keeps its cache in memory.

``scripts/run-demo.sh`` starts uvicorn directly, without Compose. The backend's built-in
cache address names the Compose service (``redis://redis:6379/0``), so a Demo the script
started showed "The cache server is not answering" on its Health page. The script now
exports an empty ``REDIS_URL`` unless the operator named a cache server: ``TLSOC_REDIS_URL``
or ``REDIS_URL`` in the environment, or ``REDIS_URL`` in ``backend/.env`` (the backend reads
that file from its working folder). An empty address is "no cache server", which the Health
page reads as "No cache server is configured". A real deployment is untouched: the backend
default and the Compose files are unchanged.

The script tests run the real ``run-demo.sh`` in a mirror checkout whose ``python`` and
``npm`` are stubs: the stub backend records what uvicorn would have been given and exits,
which ends the script's supervision loop.
"""

from __future__ import annotations

import os
import shutil
import socket
import stat
import subprocess
from pathlib import Path

import pytest

from app.cache import Cache
from app.config import Secrets

ROOT = Path(__file__).resolve().parents[2]
SCRIPT = ROOT / "scripts" / "run-demo.sh"
BASH = shutil.which("bash")

pytestmark = pytest.mark.skipif(BASH is None, reason="bash is required to run run-demo.sh")

# The stub backend: record whether REDIS_URL reached uvicorn, and its value, then exit.
# The dependency probe (`python -c ...`) succeeds; the seeding step reads stdin and succeeds.
STUB_PYTHON = """#!/bin/sh
case " $* " in
  *" -m uvicorn "*)
    {
      if [ "${REDIS_URL+set}" = set ]; then printf 'REDIS_URL=[%s]\\n' "$REDIS_URL"; else printf 'REDIS_URL unset\\n'; fi
      printf 'CWD=%s\\n' "$(pwd)"
    } > "$STUB_RECORD"
    exit 0 ;;
  *" -c "*) exit 0 ;;
esac
cat > /dev/null
exit 0
"""

STUB_NPM = "#!/bin/sh\nexit 0\n"

CONFIGURED = "the cache server you configured"
IN_MEMORY = "this server's memory (set TLSOC_REDIS_URL to use a cache server)"


def _free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
        probe.bind(("127.0.0.1", 0))
        return int(probe.getsockname()[1])


def _executable(path: Path, text: str) -> None:
    path.write_text(text, encoding="utf-8")
    path.chmod(path.stat().st_mode | stat.S_IXUSR | stat.S_IXGRP | stat.S_IXOTH)


@pytest.fixture()
def mirror(tmp_path: Path) -> Path:
    """A checkout with the real script and the files it reads, and stub executables."""
    repo = tmp_path / "repo"
    (repo / "scripts" / "lib").mkdir(parents=True)
    shutil.copy2(SCRIPT, repo / "scripts" / "run-demo.sh")
    shutil.copy2(ROOT / "scripts" / "lib" / "build-identity.sh", repo / "scripts" / "lib" / "build-identity.sh")
    shutil.copy2(ROOT / "VERSION", repo / "VERSION")
    venv_bin = repo / "backend" / ".venv" / "bin"
    venv_bin.mkdir(parents=True)
    (venv_bin / "activate").write_text("# stub: the test puts its stubs first on PATH\n", encoding="utf-8")
    (repo / "webui" / "node_modules").mkdir(parents=True)
    stubs = tmp_path / "stubs"
    stubs.mkdir()
    _executable(stubs / "python", STUB_PYTHON)
    _executable(stubs / "npm", STUB_NPM)
    return tmp_path


def _run(mirror: Path, extra: dict[str, str]) -> tuple[str, subprocess.CompletedProcess[str]]:
    record = mirror / "record.txt"
    env = {
        "PATH": f"{mirror / 'stubs'}{os.pathsep}{os.environ.get('PATH', '/usr/bin:/bin')}",
        "HOME": str(mirror),
        "LANG": "C.UTF-8",
        "STUB_RECORD": str(record),
        "BACKEND_PORT": str(_free_port()),
        "WEBUI_PORT": str(_free_port()),
        "DEMO_MODE": "seeded",
        # A supplied identity is used as given, so the mirror needs no git history.
        "TLSOC_BUILD_SHA": "0" * 40,
        "TLSOC_BUILD_DATE": "2026-12-16T00:00:00Z",
        "TLSOC_RELEASE_CHANNEL": "testing",
        **extra,
    }
    result = subprocess.run(
        [BASH or "bash", str(mirror / "repo" / "scripts" / "run-demo.sh")],
        cwd=mirror,
        env=env,
        capture_output=True,
        text=True,
        timeout=60,
        check=False,
    )
    assert result.returncode == 0, result.stdout + result.stderr
    assert record.is_file(), result.stdout + result.stderr
    return record.read_text(encoding="utf-8"), result


def test_the_demo_backend_gets_no_cache_server_by_default(mirror: Path) -> None:
    seen, result = _run(mirror, {})
    assert "REDIS_URL=[]\n" in seen
    assert seen.splitlines()[1] == f"CWD={mirror / 'repo' / 'backend'}"
    assert f"Cache:      {IN_MEMORY}" in result.stdout


def test_an_operator_tlsoc_redis_url_reaches_the_backend_and_is_never_printed(mirror: Path) -> None:
    address = "redis://:hunter2@cache.example.internal:6379/0"
    seen, result = _run(mirror, {"TLSOC_REDIS_URL": address})
    assert f"REDIS_URL=[{address}]\n" in seen
    assert f"Cache:      {CONFIGURED}" in result.stdout
    assert "hunter2" not in result.stdout + result.stderr
    assert "cache.example.internal" not in result.stdout + result.stderr


def test_an_operator_redis_url_is_left_as_set(mirror: Path) -> None:
    address = "redis://cache.example.internal:6379/1"
    seen, result = _run(mirror, {"REDIS_URL": address})
    assert f"REDIS_URL=[{address}]\n" in seen
    assert f"Cache:      {CONFIGURED}" in result.stdout


def test_an_explicitly_empty_redis_url_stays_empty(mirror: Path) -> None:
    seen, result = _run(mirror, {"REDIS_URL": ""})
    assert "REDIS_URL=[]\n" in seen
    # An empty address is no cache server, so the banner says the cache is in memory.
    assert f"Cache:      {IN_MEMORY}" in result.stdout


def test_a_lowercase_operator_redis_url_counts(mirror: Path) -> None:
    """The backend reads its settings case-insensitively, so the script leaves a
    lowercase ``redis_url`` to it and exports nothing over it."""
    address = "redis://cache.example.internal:6379/3"
    seen, result = _run(mirror, {"redis_url": address})
    assert "REDIS_URL unset\n" in seen
    assert f"Cache:      {CONFIGURED}" in result.stdout


@pytest.mark.parametrize(
    "line",
    [
        "REDIS_URL=redis://cache.example.internal:6379/2",
        "  export redis_url = redis://cache.example.internal:6379/2",
    ],
)
def test_a_cache_server_in_backend_env_is_left_to_the_backend(mirror: Path, line: str) -> None:
    (mirror / "repo" / "backend" / ".env").write_text(f"# local\n{line}\n", encoding="utf-8")
    seen, result = _run(mirror, {})
    # Nothing exported, so the backend reads backend/.env (an exported value would win).
    assert "REDIS_URL unset\n" in seen
    assert f"Cache:      {CONFIGURED}" in result.stdout


@pytest.mark.parametrize(
    "line",
    ["REDIS_URL=", 'REDIS_URL=""', "export REDIS_URL=''", "REDIS_URL=   # no cache server"],
)
def test_an_empty_cache_address_in_backend_env_is_no_cache_server(mirror: Path, line: str) -> None:
    """An empty value in ``backend/.env`` names no cache server: the script exports the
    same empty address (an exported value wins over the file) and says the cache is in
    memory, never that the operator configured one."""
    (mirror / "repo" / "backend" / ".env").write_text(f"{line}\n", encoding="utf-8")
    seen, result = _run(mirror, {})
    assert "REDIS_URL=[]\n" in seen
    assert f"Cache:      {IN_MEMORY}" in result.stdout


def test_an_empty_address_is_no_cache_server_and_the_default_is_unchanged(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """What the exported value means to the backend: an empty REDIS_URL is "no cache
    server" (the Health page's `cache_memory_only` note), while a deployment that sets
    nothing keeps the Compose address it has always had."""
    monkeypatch.delenv("REDIS_URL", raising=False)
    assert Secrets(_env_file=None).redis_url == "redis://redis:6379/0"
    assert Cache(Secrets(_env_file=None).redis_url).status()["configured"] is True

    monkeypatch.setenv("REDIS_URL", "")
    secrets = Secrets(_env_file=None)
    assert secrets.redis_url == ""
    status = Cache(secrets.redis_url).status()
    assert status["configured"] is False
    assert status["backend"] == "memory"
