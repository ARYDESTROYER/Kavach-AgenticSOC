"""I69: the heap collection leaves stays frozen for the whole run (``conftest.py``).

``pytest_collection_finish`` collects and freezes it once; ``earlier_heap_frozen`` freezes
the earlier tests' heap for one test and, while the session freeze is in place, leaves it
frozen afterwards, since ``gc.unfreeze()`` would release the session's freeze too; the end of
the file, once its last test has let go of its fixture values, then collects what that freeze
kept and the file dropped, and freezes again (``_refreeze_session_heap``, from
``pytest_runtest_protocol``). The tests run in file order: the third reads the frozen count
after the second's fixture has been torn down. A frozen object is still freed when its last
reference goes, so the count only falls from the one recorded at collection, and
``gc.unfreeze()`` takes it to 0. What a test allocates is still collected. The last test runs
the wiring in a pytest run of its own, over three files.
"""

from __future__ import annotations

import gc
import json
import os
import subprocess
import sys
import weakref
from pathlib import Path


def _conftest():
    """The conftest pytest loaded (its hooks and fixtures), not a second import of it."""
    mod = sys.modules["conftest"]
    assert Path(mod.__file__).resolve() == Path(__file__).with_name("conftest.py").resolve()
    return mod


def _most_of_the_session_freeze() -> int:
    return _conftest()._SESSION_HEAP["count"] // 2


def test_the_heap_collection_leaves_is_frozen() -> None:
    state = _conftest()._SESSION_HEAP
    assert state["frozen"] is True
    assert state["count"] > 0
    assert gc.get_freeze_count() > _most_of_the_session_freeze()


def test_earlier_heap_frozen_freezes_the_heap_before_this_test(earlier_heap_frozen) -> None:
    assert gc.get_freeze_count() > _most_of_the_session_freeze()
    assert _conftest()._SESSION_HEAP["refreeze"] is True  # the end of this file collects it


def test_the_session_freeze_outlives_earlier_heap_frozen() -> None:
    """Runs after the test above: its fixture's teardown kept the session's freeze."""
    assert gc.get_freeze_count() > _most_of_the_session_freeze()


def test_a_cycle_a_test_drops_is_still_collected(earlier_heap_frozen) -> None:
    class Node:
        pass

    a, b = Node(), Node()
    a.other, b.other = b, a
    alive = weakref.ref(a)
    del a, b
    gc.collect()
    assert alive() is None


def test_what_the_freeze_kept_is_collected_when_the_file_ends() -> None:
    """A cycle alive when the earlier heap was frozen, and dropped afterwards, is out of every
    collection's reach until the end of the file collects the frozen heap again."""

    class Node:
        pass

    a, b = Node(), Node()
    a.other, b.other = b, a
    alive = weakref.ref(a)
    gc.collect()
    gc.freeze()  # as earlier_heap_frozen does while the session freeze is on
    del a, b
    gc.collect()
    assert alive() is not None
    _conftest()._refreeze_session_heap()  # what the end of the file runs
    assert alive() is None
    assert gc.get_freeze_count() > _most_of_the_session_freeze()
    assert _conftest()._SESSION_HEAP["refreeze"] is False


#: The inner run's plugin (``-p heap_probe``): the cycles its files make, weakly, and whether each
#: is gone once the run ends.
_HEAP_PROBE = """
import gc
import json
import os
import weakref

ALIVE = {}


class Node:
    pass


def cycle(name):
    a, b = Node(), Node()
    a.other, b.other = b, a
    ALIVE[name] = weakref.ref(a)
    return a


def pytest_sessionfinish(session):
    gc.collect()
    with open(os.environ["HEAP_PROBE_OUT"], "w", encoding="utf-8") as fh:
        json.dump({name: ref() is None for name, ref in ALIVE.items()}, fh)
"""

#: A file whose last test holds a module fixture's cycle in its fixture values, beside
#: ``earlier_heap_frozen``, so the cycle is frozen with the earlier heap.
_FILE_THAT_FREEZES = """
import sys

import pytest

import heap_probe


@pytest.fixture(scope="module")
def cycle():
    yield heap_probe.cycle("{name}")


def test_the_cycle_is_frozen_with_the_earlier_heap(cycle, earlier_heap_frozen):
    assert sys.modules["conftest"]._SESSION_HEAP["refreeze"] is True


def test_the_refreeze_waits_for_the_end_of_the_file(cycle):
    assert sys.modules["conftest"]._SESSION_HEAP["refreeze"] is True
"""

_NEXT_FILE = """
import gc
import sys

import heap_probe


def test_the_cycle_the_file_before_froze_and_dropped_is_collected():
    assert sys.modules["conftest"]._SESSION_HEAP["refreeze"] is False
    gc.collect()
    assert heap_probe.ALIVE["a"]() is None, "the cycle the file before froze and dropped is alive"
"""


def test_a_file_s_frozen_heap_is_collected_once_its_last_test_lets_go(tmp_path: Path) -> None:
    """The wiring, in a pytest run of its own with this conftest (NP-BTIMING-V1-1).

    pytest clears a test's fixture values only after the test's whole teardown, so the module
    fixtures the file's last test took are still held while the file's module fixtures are torn
    down. The refreeze waits until that test has let go of them: the next file finds the cycle
    the file froze and dropped collected, and so does the end of the run after the last file.
    Run inside the teardown, it froze the cycle again and kept it."""
    backend = Path(__file__).resolve().parents[1]
    (tmp_path / "conftest.py").write_text(Path(__file__).with_name("conftest.py").read_text())
    (tmp_path / "pytest.ini").write_text("[pytest]\nasyncio_mode = auto\n")
    (tmp_path / "heap_probe.py").write_text(_HEAP_PROBE)
    (tmp_path / "test_a_freezes.py").write_text(_FILE_THAT_FREEZES.replace("{name}", "a"))
    (tmp_path / "test_b_next_file.py").write_text(_NEXT_FILE)
    (tmp_path / "test_c_last_file.py").write_text(_FILE_THAT_FREEZES.replace("{name}", "c"))
    out = tmp_path / "heap_probe.json"
    env = {k: v for k, v in os.environ.items() if not k.startswith("PYTEST_")}
    env.update(PYTHONPATH=os.pathsep.join([str(backend), str(tmp_path)]), HEAP_PROBE_OUT=str(out))
    proc = subprocess.run(
        [sys.executable, "-m", "pytest", "-q", "-p", "no:cacheprovider", "-p", "heap_probe",
         "-c", str(tmp_path / "pytest.ini"), "--rootdir", str(tmp_path), str(tmp_path)],
        cwd=tmp_path, env=env, capture_output=True, text=True, timeout=600,
    )
    gone = json.loads(out.read_text()) if out.exists() else None
    output = proc.stdout[-4000:] + proc.stderr[-2000:]
    assert (proc.returncode, gone) == (0, {"a": True, "c": True}), output
    assert "5 passed" in proc.stdout, proc.stdout[-2000:]
