#!/usr/bin/env python3
"""RFC 6238 one-time codes for the screenshot pipeline's MFA account (REL, section 5.2).

The pipeline enrols a throwaway account in two-factor sign-in through the API and keeps
the secret in memory; this computes its codes with ``hmac`` and ``struct`` only, so the
capture of the **Enter your code** step needs no authenticator app. Never shipped.

    python3 scripts/screenshots/totp.py <base32 secret> [--digits 6] [--period 30]
"""

from __future__ import annotations

import argparse
import base64
import hashlib
import hmac
import struct
import time


def _key(secret_b32: str) -> bytes:
    clean = "".join(str(secret_b32).split()).upper()
    return base64.b32decode(clean + "=" * (-len(clean) % 8))


def hotp(secret_b32: str, counter: int, digits: int = 6, digest: str = "sha1") -> str:
    """The RFC 4226 code for ``counter``."""
    mac = hmac.new(_key(secret_b32), struct.pack(">Q", int(counter)), getattr(hashlib, digest)).digest()
    offset = mac[-1] & 0x0F
    value = struct.unpack(">I", mac[offset:offset + 4])[0] & 0x7FFFFFFF
    return str(value % (10 ** digits)).zfill(digits)


def totp(secret_b32: str, at: float | None = None, *, digits: int = 6, period: int = 30, digest: str = "sha1") -> str:
    """The RFC 6238 code at ``at`` (seconds since the epoch; now when omitted)."""
    moment = time.time() if at is None else float(at)
    return hotp(secret_b32, int(moment // period), digits=digits, digest=digest)


def seconds_left(at: float | None = None, period: int = 30) -> float:
    """How long the current code stays valid."""
    moment = time.time() if at is None else float(at)
    return period - (moment % period)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("secret")
    parser.add_argument("--digits", type=int, default=6)
    parser.add_argument("--period", type=int, default=30)
    args = parser.parse_args(argv)
    print(totp(args.secret, digits=args.digits, period=args.period))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
