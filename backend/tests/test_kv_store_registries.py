"""I73: the four per KV store registries let a KV go when nothing else holds it.

``chat_feedback``, ``chat_starters``, ``hunts`` and ``source_tests`` (``backend/app/stores/``)
each keep one store per KV, so its per key locks serialise this process's writes. Before I73
each mapped the KV weakly to a store that holds the KV, so no entry ever went: every KV they
saw, and all it holds (the Demo's after Demo Mode was turned off or reset), lived until the
process ended (NP-BTIMING-V1-2). Each is now keyed by the KV's id, the KV holds its store,
the registry holds both weakly, and a ``weakref.finalize`` on the KV removes the entry.
"""

from __future__ import annotations

import gc
import weakref
from typing import Any

import pytest

from app.es.fake import InMemoryESClient
from app.stores import chat_feedback, chat_starters, hunts, source_tests
from app.stores.memory import EsKVStore

REGISTRIES = [
    pytest.param(chat_feedback, chat_feedback.feedback_store_for, chat_feedback.ChatFeedbackStore,
                 id="chat_feedback"),
    pytest.param(chat_starters, chat_starters.starters_store_for, chat_starters.ChatStartersStore,
                 id="chat_starters"),
    pytest.param(hunts, hunts.hunt_store_for, hunts.HuntStore, id="hunts"),
    pytest.param(source_tests, source_tests.source_test_store_for, source_tests.SourceTestStore,
                 id="source_tests"),
]


def _kv() -> EsKVStore:
    return EsKVStore(InMemoryESClient())


@pytest.mark.parametrize(("module", "store_for", "cls"), REGISTRIES)
def test_a_dropped_kv_leaves_the_registry_and_is_collected(module: Any, store_for: Any, cls: Any) -> None:
    gc.collect()
    before = len(module._STORES)
    kv = _kv()
    kv_gone, store = weakref.ref(kv), store_for(kv)
    store_gone = weakref.ref(store)
    assert isinstance(store, cls) and len(module._STORES) == before + 1

    # A caller that still holds the store keeps its KV, as before: never a store over a dead KV.
    del kv
    gc.collect()
    assert kv_gone() is store._kv and len(module._STORES) == before + 1

    del store
    gc.collect()
    assert kv_gone() is None and store_gone() is None
    assert len(module._STORES) == before


@pytest.mark.parametrize(("module", "store_for", "cls"), REGISTRIES)
def test_the_same_live_kv_gets_the_same_store(module: Any, store_for: Any, cls: Any) -> None:
    kv, other = _kv(), _kv()
    store = store_for(kv)
    assert store_for(kv) is store and store._kv is kv
    assert store_for(other) is not store and store_for(other)._kv is other

    # No caller holds the store between calls: the KV does, so its locks stay the same ones.
    held = weakref.ref(store)
    del store
    gc.collect()
    assert held() is not None and store_for(kv) is held()

    # The test suite's per file release (``conftest.py``) clears the registry: the next call
    # builds a fresh store over the same KV, as before I73.
    module._STORES.clear()
    fresh = store_for(kv)
    assert fresh is not held() and fresh._kv is kv and store_for(kv) is fresh


@pytest.mark.parametrize(("module", "store_for", "cls"), REGISTRIES)
def test_a_new_kv_on_a_dead_kv_s_id_gets_a_new_store(module: Any, store_for: Any, cls: Any) -> None:
    # An entry a dead KV left under the id a new KV took (as if its finalizer had not run yet).
    dead = _kv()
    store_for(dead)
    left = module._STORES[id(dead)]
    del dead
    gc.collect()
    new = _kv()
    module._STORES[id(new)] = left
    store = store_for(new)
    assert store._kv is new and module._STORES[id(new)][0]() is new

    # An entry of another live KV under the new KV's id: never its store.
    other, newer = _kv(), _kv()
    other_store = store_for(other)
    module._STORES[id(newer)] = module._STORES[id(other)]
    newer_store = store_for(newer)
    assert newer_store is not other_store and newer_store._kv is newer
    assert store_for(other) is other_store


@pytest.mark.parametrize(("module", "store_for", "cls"), REGISTRIES)
def test_a_kv_s_finalizer_removes_only_the_entry_it_registered(module: Any, store_for: Any, cls: Any) -> None:
    kv, other = _kv(), _kv()
    store_for(kv)
    other_store = store_for(other)
    stack = id(kv)
    planted = module._STORES[id(other)]
    module._STORES[stack] = planted  # as if another KV had taken the id before this one's finalizer ran
    del kv
    gc.collect()
    assert module._STORES.get(stack) is planted and planted[1]() is other_store
    del module._STORES[stack]
