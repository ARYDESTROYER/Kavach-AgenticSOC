"""Round 20 (LOGS-D23, N1): the decision core is untouched.

``engine/risk.py``, the source of ``decide``, ``engine/signatures.py`` and
``engine/case_manager.py`` match SHA-256 constants (the CI lane checks out one commit, so a
``git show`` of the round's base would skip). The Round 20 pure modules import nothing from the
decision core. N2 and N3 (the v2 model calls and the fence) are part 1 step B.
"""

from __future__ import annotations

import ast
import hashlib
import inspect
from pathlib import Path

from app.engine.case_manager import decide

APP = Path(__file__).resolve().parents[1] / "app"

RISK_PY_SHA256 = "eedefbf740f5082c211c565b3774d49f553f43d513ed55bffed940a9db19b42d"
DECIDE_SOURCE_SHA256 = "ddd835c03eb2815182e62f78f80646ffeb8dd636b466f4a142760629573faa50"
SIGNATURES_PY_SHA256 = "6176901285784adeaa882c48eb705bfdf757436247edcffd7960af77c48eab0a"
CASE_MANAGER_PY_SHA256 = "df09001ff38d6e988d5210f1df99e5ff30943a766418fcdadadedcc8338bceb0"

#: The Round 20 LOGS modules that must never reach the decision core.
LOGS_PURE_MODULES = ("record_kind", "source_read_limiter", "read_audit")


def _sha(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def test_the_decision_core_is_byte_identical() -> None:
    assert _sha(APP / "engine" / "risk.py") == RISK_PY_SHA256
    assert hashlib.sha256(inspect.getsource(decide).encode("utf-8")).hexdigest() == DECIDE_SOURCE_SHA256
    assert _sha(APP / "engine" / "signatures.py") == SIGNATURES_PY_SHA256
    assert _sha(APP / "engine" / "case_manager.py") == CASE_MANAGER_PY_SHA256


def _imports(path: Path) -> list[str]:
    tree = ast.parse(path.read_text(encoding="utf-8"))
    names: list[str] = []
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            names.extend(alias.name for alias in node.names)
        elif isinstance(node, ast.ImportFrom):
            module = "." * node.level + (node.module or "")
            names.append(module)
            names.extend(f"{module}.{alias.name}" for alias in node.names)
    return names


def test_the_logs_modules_never_import_the_decision_core() -> None:
    for name in LOGS_PURE_MODULES:
        imports = _imports(APP / "engine" / f"{name}.py")
        for banned in ("case_manager", "engine.risk", ".risk", "signatures"):
            assert not any(i.endswith(banned) or f"{banned}." in i for i in imports), (name, banned, imports)
