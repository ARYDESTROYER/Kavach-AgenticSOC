"""Round 19 SRC (sources SPEC 4.2): every new source-check read runs on the read-only
log client only (#1), never on the management client, and the base defaults answer
``None`` (a check then reads "This client cannot run this check.")."""

from __future__ import annotations

from typing import Any

import pytest

from app.config import Secrets
from app.es.base import BaseESClient
from app.es.client import RealESClient


class _Recorder:
    """Stands in for one ``AsyncElasticsearch``: every attribute path is callable and
    records the call."""

    def __init__(self, name: str, log: list[str]) -> None:
        self._name = name
        self._log = log

    def __getattr__(self, attr: str) -> Any:
        return _Recorder(f"{self._name}.{attr}", self._log)

    async def __call__(self, *args: Any, **kwargs: Any) -> dict[str, Any]:
        self._log.append(self._name)
        return {"ok": True}


@pytest.fixture
def client() -> tuple[RealESClient, list[str]]:
    real = RealESClient(Secrets(es_url="https://es.corp:9200", es_api_key="RO", es_mgmt_api_key="MGMT"))
    log: list[str] = []
    real._ro = _Recorder("ro", log)  # type: ignore[assignment]
    real._mgmt = _Recorder("mgmt", log)  # type: ignore[assignment]
    return real, log


async def test_every_check_read_uses_the_read_only_client(client) -> None:
    real, log = client
    await real.info_logs()
    await real.authenticate_logs()
    await real.authinfo_logs()
    await real.has_privileges_logs(["monitor"], [{"names": ["x-*"], "privileges": ["read"]}])
    await real.resolve_index_logs("x-*")
    await real.index_settings_logs("x-*", ["index.max_result_window"])
    await real.field_caps_logs("x-*", ["@timestamp"], include_unmapped=True)
    assert log and all(entry.startswith("ro.") for entry in log), log
    assert set(log) == {
        "ro.info", "ro.security.authenticate", "ro.perform_request", "ro.security.has_privileges",
        "ro.indices.resolve_index", "ro.indices.get_settings", "ro.field_caps",
    }


async def test_without_a_read_key_the_reads_refuse() -> None:
    real = RealESClient(Secrets(es_url="https://es.corp:9200", es_api_key=None, es_mgmt_api_key="MGMT"))
    with pytest.raises(RuntimeError, match="is not configured"):
        await real.info_logs()
    with pytest.raises(RuntimeError, match="is not configured"):
        await real.authenticate_logs()


class _Minimal(BaseESClient):
    async def ping(self) -> bool:
        return True

    async def search_logs(self, index: str, body: dict[str, Any]) -> dict[str, Any]:
        return {}

    async def index_template_exists(self, name: str) -> bool:
        return False

    async def put_index_template(self, name: str, body: dict[str, Any]) -> None:
        return None

    async def index_exists(self, name: str) -> bool:
        return False

    async def create_index(self, name: str, body: dict[str, Any] | None = None) -> None:
        return None

    async def index_doc(self, index, doc, doc_id=None, refresh=False) -> str:  # noqa: ANN001
        return ""

    async def get_doc(self, index: str, doc_id: str) -> dict[str, Any] | None:
        return None

    async def update_doc(self, index, doc_id, doc, refresh=False) -> None:  # noqa: ANN001
        return None

    async def search(self, index: str, body: dict[str, Any]) -> dict[str, Any]:
        return {}

    async def count(self, index: str, body: dict[str, Any]) -> int:
        return 0

    async def close(self) -> None:
        return None


async def test_base_defaults_answer_none() -> None:
    c = _Minimal()
    assert await c.info_logs() is None
    assert await c.authenticate_logs() is None
    assert await c.authinfo_logs() is None
    assert await c.has_privileges_logs([], []) is None
    assert await c.resolve_index_logs("x") is None
    assert await c.index_settings_logs("x", []) is None
    assert await c.field_caps_logs("x", include_unmapped=True) is None
