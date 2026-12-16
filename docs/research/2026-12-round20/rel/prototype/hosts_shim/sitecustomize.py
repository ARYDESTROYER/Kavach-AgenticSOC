"""Prototype (REL spec phase): show a documentation host name, connect to the local stand-in.

``AGENTIC_SOC_SHOT_HOSTS="elasticsearch:9200=172.18.0.4>127.0.0.1:23939"`` does two things,
for that one name and port only:

* ``getaddrinfo("elasticsearch", 9200)`` answers the shown address ``172.18.0.4`` and port
  9200, so Test connection's C1 reads "elasticsearch" resolves to 172.18.0.4; port 9200, the
  way a Compose network answers, and never names a loopback address;
* a connect to ``(172.18.0.4, 9200)`` goes to the stand-in at ``127.0.0.1:23939``, so the
  backend's Elasticsearch client and Test connection's own reach (C2, TLS with
  ``server_hostname="elasticsearch"``) talk to the stand-in.

Nothing else changes: every other name, address and port takes the original functions. The
backend must run with ``--loop asyncio`` (uvloop resolves and connects without these Python
functions). Loaded only by putting this folder first on the backend's ``PYTHONPATH`` in the
screenshot pipeline; never shipped. ``install()`` and ``uninstall()`` let a test patch and
restore it; the patch happens at import only when Python loads this file as
``sitecustomize``.
"""

from __future__ import annotations

import os
import socket

_REAL_GETADDRINFO = socket.getaddrinfo
_REAL_CONNECT = socket.socket.connect
_REAL_CONNECT_EX = socket.socket.connect_ex
#: (name, port) -> shown address; (shown address, port) -> real (host, port).
_NAMES: dict[tuple[str, int], str] = {}
_TARGETS: dict[tuple[str, int], tuple[str, int]] = {}


def parse(spec: str) -> tuple[dict[tuple[str, int], str], dict[tuple[str, int], tuple[str, int]]]:
    """``name:port=shown>host:port[,...]`` into the two maps."""
    names: dict[tuple[str, int], str] = {}
    targets: dict[tuple[str, int], tuple[str, int]] = {}
    for item in filter(None, (part.strip() for part in spec.split(","))):
        left, right = item.split("=", 1)
        shown, real = right.split(">", 1)
        lhost, lport = left.rsplit(":", 1)
        rhost, rport = real.rsplit(":", 1)
        names[(lhost.lower(), int(lport))] = shown
        targets[(shown, int(lport))] = (rhost, int(rport))
    return names, targets


def _getaddrinfo(host, port, *args, **kwargs):
    try:
        key = (str(host or "").lower(), int(port or 0))
    except (TypeError, ValueError):
        key = None
    if key in _NAMES:
        return _REAL_GETADDRINFO(_NAMES[key], port, *args, **kwargs)
    return _REAL_GETADDRINFO(host, port, *args, **kwargs)


def _mapped(address):
    if isinstance(address, tuple) and len(address) >= 2:
        target = _TARGETS.get((str(address[0]), int(address[1])))
        if target is not None:
            return target
    return address


def _connect(self, address):
    return _REAL_CONNECT(self, _mapped(address))


def _connect_ex(self, address):
    return _REAL_CONNECT_EX(self, _mapped(address))


def install(spec: str) -> None:
    """Patch name lookup and connect for the names in ``spec``."""
    names, targets = parse(spec)
    _NAMES.clear()
    _NAMES.update(names)
    _TARGETS.clear()
    _TARGETS.update(targets)
    socket.getaddrinfo = _getaddrinfo
    socket.socket.connect = _connect
    socket.socket.connect_ex = _connect_ex


def uninstall() -> None:
    """Restore the original functions."""
    socket.getaddrinfo = _REAL_GETADDRINFO
    socket.socket.connect = _REAL_CONNECT
    socket.socket.connect_ex = _REAL_CONNECT_EX
    _NAMES.clear()
    _TARGETS.clear()


if __name__ == "sitecustomize" and os.environ.get("AGENTIC_SOC_SHOT_HOSTS"):
    install(os.environ["AGENTIC_SOC_SHOT_HOSTS"])
