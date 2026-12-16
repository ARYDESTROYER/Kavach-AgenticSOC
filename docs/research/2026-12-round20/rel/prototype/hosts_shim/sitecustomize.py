"""Prototype (REL spec phase): map documentation host names to the local stub, for captures only.

``AGENTIC_SOC_SHOT_HOSTS="elasticsearch:9200=127.0.0.1:23939"`` makes ``getaddrinfo`` answer
the stub's address and port for that one name and port, so the backend (its Elasticsearch
client and Test connection's own name lookup and reach) talks to the stub while the Console
shows the address an operator would type. Loaded only by putting this folder first on the
backend's ``PYTHONPATH`` in the screenshot pipeline; never shipped.
"""

import os
import socket

_REAL = socket.getaddrinfo
_MAP: dict[tuple[str, int], tuple[str, int]] = {}
for item in filter(None, os.environ.get("AGENTIC_SOC_SHOT_HOSTS", "").split(",")):
    left, right = item.split("=", 1)
    lhost, lport = left.rsplit(":", 1)
    rhost, rport = right.rsplit(":", 1)
    _MAP[(lhost.lower(), int(lport))] = (rhost, int(rport))


def _getaddrinfo(host, port, *args, **kwargs):
    key = (str(host or "").lower(), int(port or 0)) if str(port or "0").isdigit() else None
    if key in _MAP:
        rhost, rport = _MAP[key]
        return _REAL(rhost, rport, *args, **kwargs)
    return _REAL(host, port, *args, **kwargs)


if _MAP:
    socket.getaddrinfo = _getaddrinfo
