"""Connector registry — discovery for built-in and third-party connectors.

Built-ins (the Elastic/OpenSearch pull connectors and every push receiver) are
registered here. Out-of-tree connectors register via the ``tlsoc.connectors``
entry-point group, so the community can ``pip install tlsoc-connector-<vendor>``
and have it appear in the wizard with zero core change.

The registry's primary consumers are the first-run wizard (``manifests()`` lists
every connector + its auth/config fields) and the source-wiring code (maps a
configured ``SourceType`` to its connector class).
"""

from __future__ import annotations

import logging

from ..constants import SourceType
from ..plugins.registry import EntryPointRegistry
from .base import AuthField, Connector, ConnectorManifest, PullConnector, PushReceiver
from .elastic import ElasticConnector
from .opensearch import OpenSearchConnector
from .presets import presets_for
from .receivers import BUILTIN_RECEIVERS
from .receivers.common import PayloadReceiver
from .receivers.syslog import SyslogReceiver
from .wazuh import WazuhConnector

logger = logging.getLogger("tlsoc.connectors.registry")

ENTRY_POINT_GROUP = "tlsoc.connectors"

# Built-in PULL connectors (push receivers come from BUILTIN_RECEIVERS).
_BUILTIN_PULL: list[type[Connector]] = [ElasticConnector, OpenSearchConnector, WazuhConnector]

#: Round 21 (SRC-D7): the records list field every payload receiver except syslog
#: offers, added here so no receiver manifest is edited for it.
RECORDS_PATH_FIELD_KEY = "records_path"
RECORDS_PATH_HELP = (
    "Leave blank when each message is one record. When a message wraps its records in a "
    "list, enter the list's field name: Records for AWS CloudTrail, records for Azure "
    "diagnostic settings, Microsoft Entra ID and Microsoft Defender XDR."
)


def _records_path_field() -> AuthField:
    return AuthField(key=RECORDS_PATH_FIELD_KEY, label="Records list field", type="string",
                     default="", placeholder="Records", help=RECORDS_PATH_HELP, group="Format")


def _is_builtin(cls: type[Connector]) -> bool:
    return cls in _BUILTIN_PULL or cls in BUILTIN_RECEIVERS


def _connector_key(cls: type[Connector]) -> SourceType | None:
    """The registry key for a connector class (its declared ``source_type``)."""
    return getattr(cls, "source_type", None)


class ConnectorRegistry:
    """A mapping of ``SourceType`` → connector class, with manifest listing.

    Round 5 (Coupling-F): the ``SourceType -> class`` map, ``register`` precedence
    log, ``get`` + entry-point discovery are the shared
    :class:`app.plugins.registry.EntryPointRegistry`; this class keeps its connector-
    specific manifest augmentation (push-receiver ``browse`` capability + generic
    ``setup_help``) + the pull/receiver type checks on top. Behaviour is byte-identical.
    """

    def __init__(self) -> None:
        self._reg: EntryPointRegistry[SourceType, type[Connector]] = EntryPointRegistry(
            ENTRY_POINT_GROUP, _connector_key, what="connector", log=logger,
        )

    # The historical ``self._classes`` dict is preserved as a live view onto the
    # generic's store so any in-tree caller that reached ``registry._classes`` (e.g. the
    # demo toggle's ``._classes.pop``) keeps working byte-identically.
    @property
    def _classes(self) -> dict[SourceType, type[Connector]]:
        return self._reg._items  # noqa: SLF001 — same package, deliberate live view

    def register(self, cls: type[Connector]) -> None:
        self._reg.register(cls)

    def get(self, source_type: SourceType) -> type[Connector] | None:
        return self._reg.get(source_type)

    @staticmethod
    def _with_browse(cls: type[Connector], m: ConnectorManifest) -> ConnectorManifest:
        """Ensure a push receiver advertises the ``browse`` capability (it gets a
        live-tail buffer), without editing ~16 manifests. Pull connectors declare
        ``browse`` in their own manifest, so this only augments receivers. Defensive:
        a missing/odd capabilities list never raises.

        Also guarantees every manifest exposes a non-empty ``setup_help`` (Wave 5 /
        F9): connectors that ship a curated guide keep it; any that don't get a concise
        generic one synthesised from their field schema, so the wizard's contextual-help
        affordance is present for ALL ~19 connectors with zero per-connector boilerplate."""
        try:
            if issubclass(cls, PushReceiver) and "browse" not in (m.capabilities or []):
                m.capabilities = list(m.capabilities or []) + ["browse"]
        except Exception:  # noqa: BLE001 — augmentation must never break listing
            pass
        try:
            if not (m.setup_help or "").strip():
                m.setup_help = ConnectorRegistry._default_setup_help(m)
        except Exception:  # noqa: BLE001 — augmentation must never break listing
            pass
        # Round 21 (SRC-D7): the records list field on every payload receiver but syslog,
        # unless its manifest already declares the key.
        try:
            if (issubclass(cls, PayloadReceiver) and not issubclass(cls, SyslogReceiver)
                    and all(f.key != RECORDS_PATH_FIELD_KEY for f in (*m.auth_fields, *m.config_fields))):
                m.config_fields = [*m.config_fields, _records_path_field()]
        except Exception:  # noqa: BLE001 (augmentation must never break listing)
            pass
        # Round 21 (SRC-D17): the vendor presets over a built-in connector, fresh deep
        # copies per manifest. A plugin connector gets none.
        try:
            m.presets = presets_for(m.source_type) if _is_builtin(cls) else []
        except Exception:  # noqa: BLE001 (augmentation must never break listing)
            m.presets = []
        return m

    @staticmethod
    def _default_setup_help(m: ConnectorManifest) -> str:
        """Synthesise a concise, generic setup guide from a manifest's field schema.

        Round 21 (KGD-D7): plain numbered text, one ``N. `` step per line, like the curated
        guides. Lists the required fields, says which credentials are stored write-only
        (never echoed, #10) and asks for the least access the source needs: a queue
        consumer needs more than read (SQS deletes received messages, Pub/Sub acknowledges
        them, a Kafka consumer commits offsets). Used only when a connector ships no
        curated ``setup_help``."""
        required = [f.label for f in (m.auth_fields + m.config_fields) if f.required]
        secret = [f.label for f in m.auth_fields if f.secret]
        steps: list[str] = []
        if required:
            steps.append("Fill in the required fields: " + ", ".join(required) + ".")
        if secret:
            names = secret[0] if len(secret) == 1 else ", ".join(secret[:-1]) + " and " + secret[-1]
            verb = "is" if len(secret) == 1 else "are"
            steps.append(f"{names} {verb} stored write-only and never shown again.")
        steps.append("Use a credential with the least access this source needs to read or "
                     "receive, never an administrator.")
        steps.append("Save the source, then open its Test tab.")
        return "\n".join(f"{n}. {text}" for n, text in enumerate(steps, 1))

    def manifest(self, source_type: SourceType) -> ConnectorManifest | None:
        cls = self._classes.get(source_type)
        if cls is None:
            return None
        return self._with_browse(cls, cls.manifest())

    def manifests(self) -> list[ConnectorManifest]:
        """Every connector's manifest, sorted for stable wizard display."""
        out: list[ConnectorManifest] = self._reg.iter_manifests(  # type: ignore[assignment]
            lambda cls: cls.manifest(),
            transform=lambda cls, m: self._with_browse(cls, m),
        )
        out.sort(key=lambda m: (m.category, m.display_name))
        return out

    def source_types(self) -> list[SourceType]:
        return list(self._classes.keys())

    def is_pull(self, source_type: SourceType) -> bool:
        cls = self._classes.get(source_type)
        return bool(cls and issubclass(cls, PullConnector))

    def is_receiver(self, source_type: SourceType) -> bool:
        cls = self._classes.get(source_type)
        return bool(cls and issubclass(cls, PushReceiver))


def _load_entry_point_connectors(reg: ConnectorRegistry) -> None:
    """Discover out-of-tree connectors registered under ``tlsoc.connectors``."""
    reg._reg.discover()  # noqa: SLF001 — same package; discovery is isolated + warned


def _build_default_registry() -> ConnectorRegistry:
    reg = ConnectorRegistry()
    for cls in _BUILTIN_PULL:
        reg.register(cls)
    for cls in BUILTIN_RECEIVERS:
        reg.register(cls)
    _load_entry_point_connectors(reg)
    return reg


_registry: ConnectorRegistry | None = None


def get_registry() -> ConnectorRegistry:
    """The process-wide connector registry (built once, lazily)."""
    global _registry
    if _registry is None:
        _registry = _build_default_registry()
    return _registry


# NOTE (audit #46): there is intentionally NO ``set_demo_registered`` toggle. The old
# one was orphaned dead code — nothing ever called it, so the "DemoPullConnector is
# registered only while demo is active" behavior it documented never actually happened.
# Demo Mode is driven by the seeded demo sources + the deterministic demo runtime
# (``engine/demo_sources.py`` / ``engine/demo_runtime.py``), NOT by registering a live
# connector. ``connectors/demo.DemoPullConnector`` is a TEST-ONLY class (directly
# instantiated in tests); it is not auto-registered in the connector registry.
