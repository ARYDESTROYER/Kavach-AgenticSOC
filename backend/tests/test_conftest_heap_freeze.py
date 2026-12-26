"""I69: the heap collection leaves stays frozen for the whole run (``conftest.py``).

``pytest_collection_finish`` collects and freezes it once; ``earlier_heap_frozen`` freezes
the earlier tests' heap for one test and, while the session freeze is in place, leaves it
frozen afterwards, since ``gc.unfreeze()`` would release the session's freeze too; the end of
the file then collects what that freeze kept and the file dropped, and freezes again
(``_refreeze_session_heap``). The tests run in file order: the third reads the frozen count
after the second's fixture has been torn down. A frozen object is still freed when its last
reference goes, so the count only falls from the one recorded at collection, and
``gc.unfreeze()`` takes it to 0. What a test allocates is still collected.
"""

from __future__ import annotations

import gc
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
